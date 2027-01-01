import { describe, expect, it } from 'vitest';
import { buildViaProxyConfig } from '../src/core/viaproxy/manager.js';

describe('buildViaProxyConfig', () => {
  it('keeps numeric-looking versions as strings', () => {
    for (const version of ['26.4', '1.5', '1.1']) {
      expect(buildViaProxyConfig(25000, 'mc.example.com', 25565, version)).toContain(`version: "${version}"`);
    }
  });
});
