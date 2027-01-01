import net from 'node:net';
import { componentToPlainText, parseMinecraftText, segmentsToLegacyText } from '../../shared/minecraft-text.js';

export interface RawSlpResponse {
  latencyMs: number;
  protocol: number | null;
  versionName: string;
  motdRaw: string;
  motdPlain: string;
  playersOnline: number | null;
  playersMax: number | null;
  favicon?: string;
  legacyPing: boolean;
}

function writeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buffer: Buffer, offset: number): { value: number; bytesRead: number } | null {
  let numRead = 0;
  let result = 0;
  let read = 0;
  do {
    if (offset + numRead >= buffer.length) return null;
    read = buffer[offset + numRead]!;
    const value = read & 0x7f;
    result |= value << (7 * numRead);
    numRead++;
    if (numRead > 5) {
      throw new Error('VarInt too big');
    }
  } while ((read & 0x80) !== 0);
  return { value: result, bytesRead: numRead };
}

function writeMcString(str: string): Buffer {
  const strBuf = Buffer.from(str, 'utf8');
  return Buffer.concat([writeVarInt(strBuf.length), strBuf]);
}

function framePacket(packetId: number, payload: Buffer): Buffer {
  const idBuf = writeVarInt(packetId);
  const body = Buffer.concat([idBuf, payload]);
  return Buffer.concat([writeVarInt(body.length), body]);
}

/**
 * Performs a modern JSON Server List Ping (1.7 - 26.4.1).
 */
export async function modernServerListPing(
  host: string,
  port: number,
  timeoutMs = 5000,
  handshakeProtocol = 775
): Promise<RawSlpResponse> {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const socket = net.createConnection({ host, port });
    let settled = false;
    let chunks: Buffer[] = [];
    let totalBytes = 0;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn();
    };

    const timer = setTimeout(() => {
      finish(() => reject(new Error(`SLP zaman aşımı (${timeoutMs}ms)`)));
    }, timeoutMs);

    socket.on('error', (err) => {
      finish(() => reject(err));
    });

    socket.on('connect', () => {
      try {
        const portBuf = Buffer.allocUnsafe(2);
        portBuf.writeUInt16BE(port, 0);
        const handshakePayload = Buffer.concat([
          writeVarInt(handshakeProtocol),
          writeMcString(host),
          portBuf,
          writeVarInt(1), // Status state
        ]);
        socket.write(framePacket(0x00, handshakePayload));
        socket.write(framePacket(0x00, Buffer.alloc(0))); // Status request
      } catch (err) {
        finish(() => reject(err instanceof Error ? err : new Error(String(err))));
      }
    });

    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      totalBytes += chunk.length;
      if (totalBytes > 1024 * 1024) {
        finish(() => reject(new Error('SLP yanıtı çok büyük')));
        return;
      }

      const buf = Buffer.concat(chunks, totalBytes);
      const lenVar = readVarInt(buf, 0);
      if (!lenVar) return;
      const packetEnd = lenVar.bytesRead + lenVar.value;
      if (buf.length < packetEnd) return;

      try {
        const idVar = readVarInt(buf, lenVar.bytesRead);
        if (!idVar || idVar.value !== 0x00) {
          finish(() => reject(new Error('Beklenmeyen SLP paket kimliği')));
          return;
        }
        const jsonLenOffset = lenVar.bytesRead + idVar.bytesRead;
        const jsonLenVar = readVarInt(buf, jsonLenOffset);
        if (!jsonLenVar) {
          finish(() => reject(new Error('Eksik SLP JSON uzunluğu')));
          return;
        }
        const jsonStart = jsonLenOffset + jsonLenVar.bytesRead;
        const jsonEnd = jsonStart + jsonLenVar.value;
        if (buf.length < jsonEnd) return;

        const rawJson = buf.subarray(jsonStart, jsonEnd).toString('utf8');
        const parsed = JSON.parse(rawJson) as {
          version?: { name?: string; protocol?: number };
          players?: { online?: number; max?: number };
          description?: unknown;
          favicon?: string;
        };

        const segments = parseMinecraftText(parsed.description ?? '');
        const motdRaw = segmentsToLegacyText(segments);
        const motdPlain = componentToPlainText(parsed.description ?? '');
        const latencyMs = Math.max(1, Date.now() - startTime);

        finish(() =>
          resolve({
            latencyMs,
            protocol: typeof parsed.version?.protocol === 'number' ? parsed.version.protocol : null,
            versionName: typeof parsed.version?.name === 'string' ? parsed.version.name : 'Bilinmiyor',
            motdRaw,
            motdPlain,
            playersOnline: typeof parsed.players?.online === 'number' ? parsed.players.online : null,
            playersMax: typeof parsed.players?.max === 'number' ? parsed.players.max : null,
            favicon: typeof parsed.favicon === 'string' ? parsed.favicon : undefined,
            legacyPing: false,
          })
        );
      } catch (err) {
        finish(() => reject(err instanceof Error ? err : new Error(String(err))));
      }
    });

    socket.on('close', () => {
      if (!settled) {
        finish(() => reject(new Error('Sunucu SLP yanıtı vermeden bağlantıyı kapattı')));
      }
    });
  });
}

/**
 * Legacy pre-1.7 Server List Ping fallback (1.4 - 1.6.4, protocol FE 01 FA).
 */
export async function legacyServerListPing(
  host: string,
  port: number,
  timeoutMs = 4000
): Promise<RawSlpResponse> {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const socket = net.createConnection({ host, port });
    let settled = false;
    const chunks: Buffer[] = [];

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn();
    };

    const timer = setTimeout(() => {
      finish(() => reject(new Error(`Legacy ping zaman aşımı (${timeoutMs}ms)`)));
    }, timeoutMs);

    socket.on('error', (err) => finish(() => reject(err)));

    socket.on('connect', () => {
      // 1.6 legacy ping packet
      const header = Buffer.from([0xfe, 0x01, 0xfa]);
      const pluginChannel = Buffer.from('MC|PingHost', 'utf16le').swap16();
      const hostUtf16 = Buffer.from(host, 'utf16le').swap16();
      const channelLen = Buffer.allocUnsafe(2);
      channelLen.writeUInt16BE('MC|PingHost'.length, 0);
      const restLen = Buffer.allocUnsafe(2);
      restLen.writeUInt16BE(7 + hostUtf16.length, 0);
      const protoByte = Buffer.from([78]); // 1.6.4
      const hostLen = Buffer.allocUnsafe(2);
      hostLen.writeUInt16BE(host.length, 0);
      const portBuf = Buffer.allocUnsafe(4);
      portBuf.writeInt32BE(port, 0);

      socket.write(Buffer.concat([header, channelLen, pluginChannel, restLen, protoByte, hostLen, hostUtf16, portBuf]));
    });

    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });

    socket.on('close', () => {
      if (settled) return;
      const buf = Buffer.concat(chunks);
      if (buf.length < 3 || buf[0] !== 0xff) {
        finish(() => reject(new Error('Geçersiz legacy ping yanıtı')));
        return;
      }

      try {
        const strBuf = Buffer.from(buf.subarray(3));
        strBuf.swap16();
        const decoded = strBuf.toString('utf16le');
        const latencyMs = Math.max(1, Date.now() - startTime);

        if (decoded.startsWith('§1\0')) {
          const parts = decoded.split('\0');
          const proto = Number.parseInt(parts[1] ?? '', 10);
          const versionName = parts[2] ?? 'Legacy';
          const motdRaw = parts[3] ?? '';
          const online = Number.parseInt(parts[4] ?? '', 10);
          const max = Number.parseInt(parts[5] ?? '', 10);
          finish(() =>
            resolve({
              latencyMs,
              protocol: Number.isFinite(proto) ? proto : null,
              versionName,
              motdRaw,
              motdPlain: componentToPlainText(motdRaw),
              playersOnline: Number.isFinite(online) ? online : null,
              playersMax: Number.isFinite(max) ? max : null,
              legacyPing: true,
            })
          );
          return;
        }

        // Pre-1.4 § separated format
        const parts = decoded.split('§');
        const motdRaw = parts[0] ?? '';
        const online = Number.parseInt(parts[1] ?? '', 10);
        const max = Number.parseInt(parts[2] ?? '', 10);
        finish(() =>
          resolve({
            latencyMs,
            protocol: null,
            versionName: '1.3.x / Legacy',
            motdRaw,
            motdPlain: componentToPlainText(motdRaw),
            playersOnline: Number.isFinite(online) ? online : null,
            playersMax: Number.isFinite(max) ? max : null,
            legacyPing: true,
          })
        );
      } catch (err) {
        finish(() => reject(err instanceof Error ? err : new Error(String(err))));
      }
    });
  });
}

export async function pingMinecraftServerRaw(host: string, port: number, timeoutMs = 6000): Promise<RawSlpResponse> {
  try {
    return await modernServerListPing(host, port, timeoutMs);
  } catch (modernErr) {
    try {
      return await legacyServerListPing(host, port, Math.min(timeoutMs, 3500));
    } catch {
      throw modernErr;
    }
  }
}
