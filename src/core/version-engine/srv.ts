import dns from 'node:dns/promises';
import net from 'node:net';

export interface SrvResolutionResult {
  host: string;
  port: number;
  srvUsed: boolean;
}

/**
 * Resolves Minecraft _minecraft._tcp.<domain> SRV records with timeout protection.
 * Falls back transparently to input host/port for IP literals or missing records.
 */
export async function resolveMinecraftSrv(
  host: string,
  port: number,
  timeoutMs = 2500
): Promise<SrvResolutionResult> {
  const cleanHost = host.trim();
  if (!cleanHost || net.isIP(cleanHost) !== 0 || cleanHost.toLowerCase() === 'localhost') {
    return { host: cleanHost, port, srvUsed: false };
  }
  // Only query SRV when using standard Minecraft default port
  if (port !== 25565) {
    return { host: cleanHost, port, srvUsed: false };
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    const records = await Promise.race([
      dns.resolveSrv(`_minecraft._tcp.${cleanHost}`),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('SRV timeout')), timeoutMs);
      }),
    ]);

    if (records && records.length > 0) {
      records.sort((a, b) => a.priority - b.priority || b.weight - a.weight);
      const best = records[0]!;
      const target = best.name.replace(/\.$/, '');
      if (target && best.port > 0 && best.port <= 65535) {
        return { host: target, port: best.port, srvUsed: true };
      }
    }
  } catch {
    // Missing SRV record or timeout safely falls back to original host/port
  } finally {
    if (timer) clearTimeout(timer);
  }

  return { host: cleanHost, port, srvUsed: false };
}
