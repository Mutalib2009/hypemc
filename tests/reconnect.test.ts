import { describe, expect, it } from 'vitest';
import { calculateReconnectDelayMs, classifyKickReason, shouldAutoReconnect } from '../src/core/bot/reconnect.js';

describe('Reconnect strategy & kick classifier', () => {
  it('classifies permanent kicks (ban, whitelist, invalid session)', () => {
    expect(classifyKickReason('You are banned from this server.')).toBe('permanent');
    expect(classifyKickReason('You are not white-listed on this server!')).toBe('permanent');
    expect(classifyKickReason('Failed to verify username!')).toBe('permanent');
    expect(classifyKickReason('Sunucudan yasaklandınız')).toBe('permanent');
  });

  it('classifies protocol mismatch kicks', () => {
    expect(classifyKickReason('Outdated client! Please use 26.4.1')).toBe('protocol');
    expect(classifyKickReason('multiplayer.disconnect.outdated_server')).toBe('protocol');
    expect(classifyKickReason('Unsupported protocol version')).toBe('protocol');
  });

  it('classifies transient kicks as temporary', () => {
    expect(classifyKickReason('Server closed')).toBe('temporary');
    expect(classifyKickReason('Sunucu yeniden başlatılıyor')).toBe('temporary');
    expect(classifyKickReason('Timed out')).toBe('temporary');
  });

  it('computes exponential backoff with jitter clamped to maxMs', () => {
    const d0 = calculateReconnectDelayMs({ attempt: 0, baseMs: 5000, maxMs: 60000, jitterRatio: 0.2, randomValue: 0.5 });
    const d1 = calculateReconnectDelayMs({ attempt: 1, baseMs: 5000, maxMs: 60000, jitterRatio: 0.2, randomValue: 0.5 });
    const d5 = calculateReconnectDelayMs({ attempt: 5, baseMs: 5000, maxMs: 60000, jitterRatio: 0.2, randomValue: 1 });
    expect(d0).toBe(5000);
    expect(d1).toBe(10000);
    expect(d5).toBeLessThanOrEqual(60000);

    const low = calculateReconnectDelayMs({ attempt: 1, baseMs: 5000, maxMs: 60000, jitterRatio: 0.2, randomValue: 0 });
    const high = calculateReconnectDelayMs({ attempt: 1, baseMs: 5000, maxMs: 60000, jitterRatio: 0.2, randomValue: 1 });
    expect(low).toBe(8000);
    expect(high).toBe(12000);
  });

  it('never auto-reconnects on permanent kicks or when max attempts reached', () => {
    expect(shouldAutoReconnect({ autoReconnect: true, classification: 'permanent', attempt: 0, maxAttempts: 10 })).toBe(false);
    expect(shouldAutoReconnect({ autoReconnect: true, classification: 'temporary', attempt: 10, maxAttempts: 10 })).toBe(false);
    expect(shouldAutoReconnect({ autoReconnect: false, classification: 'temporary', attempt: 0, maxAttempts: 10 })).toBe(false);
    expect(shouldAutoReconnect({ autoReconnect: true, classification: 'temporary', attempt: 2, maxAttempts: 10 })).toBe(true);
  });
});
