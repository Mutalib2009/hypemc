const SENSITIVE_COMMAND_RE =
  /(\/(?:login|l|register|reg|changepassword|cp|auth|password|pass|pin|2fa|totp)\s+)([^\n]+)/gi;

const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi;
const DISCORD_WEBHOOK_RE = /https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_\-]+/gi;
const TELEGRAM_TOKEN_RE = /(bot\d{6,12}:)[A-Za-z0-9_\-]{20,}/gi;
const KEY_VALUE_SECRET_RE =
  /((?:password|passwd|secret|token|accessToken|refreshToken|api[_-]?key|panel[_-]?token)\s*[:=]\s*["']?)([^\s"',}]+)/gi;

export function redactSensitiveText(input: string): string {
  if (!input) return input;
  return input
    .replace(SENSITIVE_COMMAND_RE, '$1[***GİZLİ***]')
    .replace(DISCORD_WEBHOOK_RE, 'https://discord.com/api/webhooks/[***GİZLİ***]')
    .replace(TELEGRAM_TOKEN_RE, '$1[***GİZLİ***]')
    .replace(BEARER_RE, '$1[***GİZLİ***]')
    .replace(KEY_VALUE_SECRET_RE, '$1[***GİZLİ***]');
}

export function isSensitiveCommand(input: string): boolean {
  const trimmed = input.trim();
  return /^\/(?:login|l|register|reg|changepassword|cp|auth|password|pass|pin|2fa|totp)(?:\s|$)/i.test(trimmed);
}

export function redactObject<T>(value: T): T {
  if (typeof value === 'string') {
    return redactSensitiveText(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(password|secret|token|webhook|apikey|api_key)/i.test(k) && typeof v === 'string' && v.length > 0) {
        out[k] = '[***GİZLİ***]';
      } else {
        out[k] = redactObject(v);
      }
    }
    return out as T;
  }
  return value;
}
