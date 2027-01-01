import { describe, expect, it } from 'vitest';
import { buildFallbackChain, decideVersionFromPing, isProtocolMismatchError } from '../src/core/version-engine/resolver.js';

describe('AUTO version decision engine', () => {
  it('selects VIAPROXY for exact 26.4.1 (779) server and warns about 26.4 incompatibility', () => {
    const res = decideVersionFromPing({ protocol: 779, versionName: '26.4.1' });
    expect(res.detectedVersion).toBe('26.4.1');
    expect(res.recommendedVersion).toBe('26.4.1');
    expect(res.recommendedMode).toBe('VIAPROXY');
    expect(res.warnings.some((w) => w.includes('779') && w.includes('778'))).toBe(true);
  });

  it('never conflates 26.4.1 with 26.4 in fallback chain', () => {
    const chain = buildFallbackChain('26.4.1', null, 3);
    expect(chain).toEqual(['26.4.1']);
    expect(chain).not.toContain('26.4');

    const chain264 = buildFallbackChain('26.4', null, 3);
    expect(chain264).toEqual(['26.4']);
    expect(chain264).not.toContain('26.4.1');
  });

  it('picks highest stable NATIVE version for Velocity/ViaVersion multi-version range', () => {
    const res = decideVersionFromPing({ protocol: 779, versionName: 'Velocity 1.8-26.4.1' });
    expect(res.versionRangeDetected).toBe(true);
    expect(res.recommendedMode).toBe('NATIVE');
    expect(res.recommendedVersion).toBe('26.1');
    expect(res.candidateVersions.length).toBeGreaterThanOrEqual(2);
  });

  it('caps fallback chain strictly to max 3 attempts', () => {
    const ping = decideVersionFromPing({ protocol: 779, versionName: 'BungeeCord 1.8.x-26.4.1' });
    const chain = buildFallbackChain(
      ping.recommendedVersion,
      {
        inputHost: 'example.com',
        inputPort: 25565,
        resolvedHost: 'example.com',
        resolvedPort: 25565,
        srvUsed: false,
        latencyMs: 42,
        protocol: 779,
        versionName: 'BungeeCord 1.8.x-26.4.1',
        motdRaw: '',
        motdPlain: '',
        playersOnline: 10,
        playersMax: 100,
        legacyPing: false,
        ...ping,
        timestamp: Date.now(),
      },
      10
    );
    expect(chain.length).toBeLessThanOrEqual(3);
  });

  it('detects protocol mismatch errors reliably', () => {
    expect(isProtocolMismatchError('Outdated client! Please use 26.4.1')).toBe(true);
    expect(isProtocolMismatchError('PartialReadError: Read error for undefined')).toBe(true);
    expect(isProtocolMismatchError('Connection refused')).toBe(false);
  });
});
