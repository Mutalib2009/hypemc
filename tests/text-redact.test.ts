import { describe, expect, it } from 'vitest';
import { componentToPlainText, parseLegacyText, parseMinecraftText } from '../src/shared/minecraft-text.js';
import { isSensitiveCommand, redactSensitiveText } from '../src/shared/redact.js';

describe('Minecraft text parser', () => {
  it('parses legacy § color codes and formatting flags', () => {
    const segs = parseLegacyText('§a§lHypeMC §r§cUltimate');
    expect(segs).toEqual([
      { text: 'HypeMC ', color: '#55FF55', bold: true },
      { text: 'Ultimate', color: '#FF5555' },
    ]);
  });

  it('parses modern JSON chat components with extra arrays', () => {
    const json = JSON.stringify({
      text: 'Merhaba ',
      color: 'gold',
      extra: [{ text: 'Dünya!', color: 'aqua', bold: true }],
    });
    const segs = parseMinecraftText(json);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ text: 'Merhaba ', color: '#FFAA00' });
    expect(segs[1]).toMatchObject({ text: 'Dünya!', color: '#55FFFF', bold: true });
    expect(componentToPlainText(json)).toBe('Merhaba Dünya!');
  });

  it('parses 24-bit legacy hex sequences (§x§r§r§g§g§b§b)', () => {
    const segs = parseLegacyText('§x§1§0§B§9§8§1Emerald');
    expect(segs[0]).toMatchObject({ text: 'Emerald', color: '#10B981' });
  });
});

describe('Sensitive data redaction', () => {
  it('masks /login, /register, and password commands', () => {
    expect(isSensitiveCommand('/login SuperSecret123')).toBe(true);
    expect(redactSensitiveText('>> /login SuperSecret123')).toBe('>> /login [***GİZLİ***]');
    expect(redactSensitiveText('/register Pass1 Pass1')).toBe('/register [***GİZLİ***]');
    expect(isSensitiveCommand('/server survival')).toBe(false);
  });

  it('masks Discord webhooks, Telegram tokens, and bearer tokens', () => {
    expect(redactSensitiveText('https://discord.com/api/webhooks/123456/abcdef_XYZ')).not.toContain('abcdef_XYZ');
    expect(redactSensitiveText('https://api.telegram.org/bot12345678:AABBCCDDEEFFGGHHIIJJKKLLMM')).not.toContain('AABBCCDD');
    expect(redactSensitiveText('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload')).not.toContain('eyJhbGci');
    expect(redactSensitiveText('password=my_secret_value')).not.toContain('my_secret_value');
  });
});
