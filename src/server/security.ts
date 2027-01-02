import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { IncomingMessage } from 'node:http';

export const AUTH_COOKIE_NAME = 'hypemc_panel_token';

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/verify',
  '/api/auth/logout',
]);

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookieHeader(cookieHeader: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader ?? '';
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function getPathname(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  const qIdx = rawUrl.indexOf('?');
  return qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
}

export function extractRequestToken(req: {
  headers: Record<string, string | string[] | undefined>;
  url?: string;
}): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const val = authHeader.slice(7).trim();
    if (val) return val;
  }

  const xToken = req.headers['x-panel-token'];
  if (typeof xToken === 'string' && xToken.trim()) {
    return xToken.trim();
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[AUTH_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken.trim();
  }

  if (req.url && req.url.includes('?')) {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const qt = u.searchParams.get('token');
      if (qt && qt.trim()) return qt.trim();
    } catch {
      // ignore malformed URL
    }
  }

  return null;
}

export function isRequestAuthorized(
  req: { headers: Record<string, string | string[] | undefined>; url?: string },
  panelToken: string
): boolean {
  if (!panelToken) return true;
  const provided = extractRequestToken(req);
  return Boolean(provided && constantTimeEqual(provided, panelToken));
}

export function setAuthCookie(reply: FastifyReply, token: string): void {
  const encoded = encodeURIComponent(token);
  reply.header(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
}

export function clearAuthCookie(reply: FastifyReply): void {
  reply.header('Set-Cookie', `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function createAuthGuard(panelToken: string) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!panelToken) return;
    const pathname = getPathname(req.url);
    if (!pathname.startsWith('/api/')) return;
    if (PUBLIC_API_PATHS.has(pathname)) return;

    if (!isRequestAuthorized(req, panelToken)) {
      return reply.code(401).send({
        error: 'Yetkisiz erişim: geçerli API token gerekli.',
        authRequired: true,
      });
    }
    return undefined;
  };
}

export function isWsAuthorized(req: IncomingMessage, panelToken: string): boolean {
  return isRequestAuthorized({ headers: req.headers, url: req.url }, panelToken);
}

export function sanitizeIdentifier(id: string): boolean {
  return /^[a-zA-Z0-9._-]{1,64}$/.test(id);
}
