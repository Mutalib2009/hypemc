import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { IncomingMessage } from 'node:http';

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractRequestToken(req: { headers: Record<string, string | string[] | undefined>; url?: string }): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const xToken = req.headers['x-panel-token'];
  if (typeof xToken === 'string' && xToken.trim()) {
    return xToken.trim();
  }
  if (req.url && req.url.includes('?')) {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const qt = u.searchParams.get('token');
      if (qt) return qt;
    } catch {
      // ignore malformed URL
    }
  }
  return null;
}

export function createAuthGuard(panelToken: string) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!panelToken) return;
    if (!req.url.startsWith('/api/')) return;
    if (req.url === '/api/health') return;

    const provided = extractRequestToken(req);
    if (!provided || !constantTimeEqual(provided, panelToken)) {
      await reply.code(401).send({ error: 'Yetkisiz erişim: geçerli API token gerekli.' });
    }
  };
}

export function isWsAuthorized(req: IncomingMessage, panelToken: string): boolean {
  if (!panelToken) return true;
  const provided = extractRequestToken({ headers: req.headers, url: req.url });
  return Boolean(provided && constantTimeEqual(provided, panelToken));
}

export function sanitizeIdentifier(id: string): boolean {
  return /^[a-zA-Z0-9._-]{1,64}$/.test(id);
}
