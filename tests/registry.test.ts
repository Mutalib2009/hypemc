import { describe, expect, it } from 'vitest';
import { getProtocolRegistry } from '../src/core/version-engine/registry.js';

describe('ProtocolRegistry', () => {
  const registry = getProtocolRegistry();

  it('strictly distinguishes 26.4.1 (779) from 26.4 (778)', () => {
    const v2641 = registry.getByProtocol(779);
    const v264 = registry.getByProtocol(778);

    expect(v2641?.version).toBe('26.4.1');
    expect(v264?.version).toBe('26.4');
    expect(v2641?.version).not.toBe(v264?.version);
    expect(v2641?.mode).toBe('VIAPROXY');
    expect(v264?.mode).toBe('VIAPROXY');
    expect(v2641?.requiresJava25).toBe(true);
    expect(v264?.requiresJava25).toBe(true);
  });

  it('routes 26.1 down to 1.8.x as NATIVE and 26.2+ / 1.7.x as VIAPROXY', () => {
    expect(registry.getConnectionMode('26.1')).toBe('NATIVE');
    expect(registry.getConnectionMode('1.21.11')).toBe('NATIVE');
    expect(registry.getConnectionMode('1.21.4')).toBe('NATIVE');
    expect(registry.getConnectionMode('1.20.4')).toBe('NATIVE');
    expect(registry.getConnectionMode('1.8.8')).toBe('NATIVE');

    expect(registry.getConnectionMode('26.2')).toBe('VIAPROXY');
    expect(registry.getConnectionMode('26.3')).toBe('VIAPROXY');
    expect(registry.getConnectionMode('1.7.10')).toBe('VIAPROXY');
    expect(registry.getConnectionMode('1.6.4')).toBe('VIAPROXY');
    expect(registry.getConnectionMode('1.0.0')).toBe('VIAPROXY');
  });

  it('prefers modern protocol 47 (1.8.9) over legacy 1.4.2 unless preferLegacy is set', () => {
    expect(registry.getByProtocol(47, false)?.version).toBe('1.8.9');
    expect(registry.getByProtocol(47, true)?.version).toBe('1.4.2');
  });

  it('extracts multi-version proxy ranges accurately', () => {
    const parsed = registry.extractVersionsFromBanner('Velocity 1.8-26.4.1');
    expect(parsed.isRange).toBe(true);
    expect(parsed.versions).toContain('26.4.1');
    expect(parsed.versions).toContain('26.1');
    expect(parsed.versions).toContain('1.21.4');
    expect(parsed.versions).toContain('1.8.8');
  });
});
