import http from 'node:http';
import type net from 'node:net';
import { SocksClient } from 'socks';
import type { ProxyConfig } from '../../shared/types.js';

/**
 * Builds a mineflayer-compatible `connect` factory for per-bot SOCKS4/SOCKS5/HTTP proxies.
 */
export function createProxyConnectFn(
  proxy: ProxyConfig,
  targetHost: string,
  targetPort: number
): ((client: { setSocket: (s: net.Socket) => void; emit: (e: string, err?: unknown) => void }) => void) | undefined {
  if (proxy.type === 'none' || !proxy.host.trim()) {
    return undefined;
  }

  return (client) => {
    if (proxy.type === 'socks4' || proxy.type === 'socks5') {
      SocksClient.createConnection({
        proxy: {
          host: proxy.host.trim(),
          port: proxy.port,
          type: proxy.type === 'socks4' ? 4 : 5,
          userId: proxy.username || undefined,
          password: proxy.password || undefined,
        },
        command: 'connect',
        destination: {
          host: targetHost,
          port: targetPort,
        },
        timeout: 12000,
      })
        .then((info) => {
          client.setSocket(info.socket);
          client.emit('connect');
        })
        .catch((err: unknown) => {
          client.emit('error', err instanceof Error ? err : new Error(String(err)));
        });
      return;
    }

    // HTTP CONNECT tunnel
    const headers: Record<string, string> = {};
    if (proxy.username) {
      const creds = Buffer.from(`${proxy.username}:${proxy.password ?? ''}`).toString('base64');
      headers['Proxy-Authorization'] = `Basic ${creds}`;
    }

    const req = http.request({
      host: proxy.host.trim(),
      port: proxy.port,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers,
      timeout: 12000,
    });

    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        client.emit('error', new Error(`HTTP Proxy CONNECT reddedildi: ${res.statusCode}`));
        return;
      }
      client.setSocket(socket);
      client.emit('connect');
    });

    req.on('timeout', () => {
      req.destroy(new Error('HTTP Proxy bağlantı zaman aşımı'));
    });

    req.on('error', (err) => {
      client.emit('error', err);
    });

    req.end();
  };
}
