export type KickClassification = 'temporary' | 'permanent' | 'protocol';

const PERMANENT_KICK_PATTERNS = [
  /\bbanned\b/i,
  /\bban\b/i,
  /yasakland/i,
  /kalıcı.*engel/i,
  /not white-?listed/i,
  /whitelist/i,
  /beyaz liste/i,
  /invalid session/i,
  /failed to verify username/i,
  /not authenticated/i,
  /invalid token/i,
  /you are not allowed/i,
  /access denied/i,
  /ip.*banned/i,
  /blacklisted/i,
  /multiplayer\.disconnect\.banned/i,
  /multiplayer\.disconnect\.ip_banned/i,
  /multiplayer\.disconnect\.not_whitelisted/i,
];

const PROTOCOL_KICK_PATTERNS = [
  /outdated client/i,
  /outdated server/i,
  /unsupported protocol/i,
  /invalid protocol/i,
  /client is outdated/i,
  /server is outdated/i,
  /incompatible/i,
  /multiplayer\.disconnect\.outdated_client/i,
  /multiplayer\.disconnect\.outdated_server/i,
  /multiplayer\.disconnect\.incompatible/i,
  /please use version/i,
  /sürüm.*uyumsuz/i,
];

export function classifyKickReason(reason: string): KickClassification {
  const clean = reason.trim();
  if (!clean) return 'temporary';

  for (const re of PROTOCOL_KICK_PATTERNS) {
    if (re.test(clean)) return 'protocol';
  }
  for (const re of PERMANENT_KICK_PATTERNS) {
    if (re.test(clean)) return 'permanent';
  }
  return 'temporary';
}

export interface BackoffOptions {
  attempt: number;
  baseMs: number;
  maxMs: number;
  jitterRatio?: number;
  randomValue?: number; // injectable for deterministic unit tests (0..1)
}

/**
 * Computes exponential backoff with symmetric jitter, clamped to [baseMs * 0.5, maxMs].
 */
export function calculateReconnectDelayMs(opts: BackoffOptions): number {
  const attempt = Math.max(0, opts.attempt);
  const baseMs = Math.max(500, opts.baseMs);
  const maxMs = Math.max(baseMs, opts.maxMs);
  const jitterRatio = Math.max(0, Math.min(0.5, opts.jitterRatio ?? 0.2));
  const rnd = opts.randomValue !== undefined ? Math.max(0, Math.min(1, opts.randomValue)) : Math.random();

  const exponential = Math.min(maxMs, baseMs * Math.pow(2, Math.min(attempt, 10)));
  const jitterFactor = 1 + (rnd * 2 - 1) * jitterRatio;
  const computed = Math.round(exponential * jitterFactor);
  return Math.max(Math.round(baseMs * 0.5), Math.min(maxMs, computed));
}

export function shouldAutoReconnect(params: {
  autoReconnect: boolean;
  classification: KickClassification;
  attempt: number;
  maxAttempts: number;
}): boolean {
  if (!params.autoReconnect) return false;
  if (params.classification === 'permanent') return false;
  if (params.maxAttempts > 0 && params.attempt >= params.maxAttempts) return false;
  return true;
}
