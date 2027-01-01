export interface FormattedSegment {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underlined?: boolean;
  strikethrough?: boolean;
  obfuscated?: boolean;
}

export const MC_COLOR_MAP: Record<string, string> = {
  '0': '#000000',
  '1': '#0000AA',
  '2': '#00AA00',
  '3': '#00AAAA',
  '4': '#AA0000',
  '5': '#AA00AA',
  '6': '#FFAA00',
  '7': '#AAAAAA',
  '8': '#555555',
  '9': '#5555FF',
  a: '#55FF55',
  b: '#55FFFF',
  c: '#FF5555',
  d: '#FF55FF',
  e: '#FFFF55',
  f: '#FFFFFF',
};

const NAMED_COLOR_MAP: Record<string, string> = {
  black: '#000000',
  dark_blue: '#0000AA',
  dark_green: '#00AA00',
  dark_aqua: '#00AAAA',
  dark_red: '#AA0000',
  dark_purple: '#AA00AA',
  gold: '#FFAA00',
  gray: '#AAAAAA',
  dark_gray: '#555555',
  blue: '#5555FF',
  green: '#55FF55',
  aqua: '#55FFFF',
  red: '#FF5555',
  light_purple: '#FF55FF',
  yellow: '#FFFF55',
  white: '#FFFFFF',
};

function resolveHexColor(color?: string): string | undefined {
  if (!color) return undefined;
  const lower = color.toLowerCase();
  if (NAMED_COLOR_MAP[lower]) return NAMED_COLOR_MAP[lower];
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  return undefined;
}

/**
 * Splits a string containing Minecraft legacy section codes (§ or &) into styled segments.
 */
export function parseLegacyText(input: string, baseStyle: Partial<FormattedSegment> = {}): FormattedSegment[] {
  const segments: FormattedSegment[] = [];
  let current: FormattedSegment = {
    text: '',
    ...baseStyle,
  };

  const flush = () => {
    if (current.text.length > 0) {
      segments.push({ ...current });
      current.text = '';
    }
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === '§' && i + 1 < input.length) {
      const next = input[i + 1]!.toLowerCase();
      // Hex color format §x§r§r§g§g§b§b
      if (next === 'x' && i + 13 < input.length) {
        let hex = '#';
        let valid = true;
        for (let h = 0; h < 6; h++) {
          if (input[i + 2 + h * 2] !== '§') {
            valid = false;
            break;
          }
          const digit = input[i + 3 + h * 2];
          if (!digit || !/[0-9a-fA-F]/.test(digit)) {
            valid = false;
            break;
          }
          hex += digit;
        }
        if (valid) {
          flush();
          current = { text: '', color: hex.toUpperCase() };
          i += 13;
          continue;
        }
      }

      if (MC_COLOR_MAP[next]) {
        flush();
        current = { text: '', color: MC_COLOR_MAP[next] };
        i += 1;
        continue;
      }

      switch (next) {
        case 'l':
          flush();
          current.bold = true;
          i += 1;
          continue;
        case 'o':
          flush();
          current.italic = true;
          i += 1;
          continue;
        case 'n':
          flush();
          current.underlined = true;
          i += 1;
          continue;
        case 'm':
          flush();
          current.strikethrough = true;
          i += 1;
          continue;
        case 'k':
          flush();
          current.obfuscated = true;
          i += 1;
          continue;
        case 'r':
          flush();
          current = { text: '' };
          i += 1;
          continue;
        default:
          break;
      }
    }
    current.text += ch;
  }

  flush();
  return segments;
}

interface McJsonComponent {
  text?: string;
  translate?: string;
  with?: unknown[];
  extra?: unknown[];
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underlined?: boolean;
  strikethrough?: boolean;
  obfuscated?: boolean;
  [key: string]: unknown;
}

function walkComponent(node: unknown, inherited: Omit<FormattedSegment, 'text'>, out: FormattedSegment[]): void {
  if (node == null) return;
  if (typeof node === 'string') {
    out.push(...parseLegacyText(node, inherited));
    return;
  }
  if (typeof node === 'number' || typeof node === 'boolean') {
    out.push({ text: String(node), ...inherited });
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      walkComponent(item, inherited, out);
    }
    return;
  }
  if (typeof node === 'object') {
    const obj = node as McJsonComponent;
    const style: Omit<FormattedSegment, 'text'> = {
      color: resolveHexColor(obj.color) ?? inherited.color,
      bold: obj.bold ?? inherited.bold,
      italic: obj.italic ?? inherited.italic,
      underlined: obj.underlined ?? inherited.underlined,
      strikethrough: obj.strikethrough ?? inherited.strikethrough,
      obfuscated: obj.obfuscated ?? inherited.obfuscated,
    };

    if (typeof obj.text === 'string' && obj.text.length > 0) {
      out.push(...parseLegacyText(obj.text, style));
    } else if (typeof obj.translate === 'string') {
      const args = Array.isArray(obj.with) ? obj.with : [];
      if (args.length > 0) {
        let argIdx = 0;
        const formatted = obj.translate.replace(/%(?:(\d+)\$)?s/g, (_m, pos?: string) => {
          const idx = pos ? Number(pos) - 1 : argIdx++;
          const val = args[idx];
          return val !== undefined ? componentToPlainText(val) : '';
        });
        out.push(...parseLegacyText(formatted, style));
      } else {
        out.push({ text: obj.translate, ...style });
      }
    }

    if (Array.isArray(obj.extra)) {
      for (const child of obj.extra) {
        walkComponent(child, style, out);
      }
    }
  }
}

export function parseMinecraftText(input: unknown): FormattedSegment[] {
  if (input == null) return [];
  let target: unknown = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        target = JSON.parse(trimmed);
      } catch {
        target = input;
      }
    }
  }
  const out: FormattedSegment[] = [];
  walkComponent(target, {}, out);
  return out;
}

export function componentToPlainText(input: unknown): string {
  return parseMinecraftText(input)
    .map((s) => s.text)
    .join('');
}

export function stripMinecraftColors(input: string): string {
  return input.replace(/§[0-9a-fk-orx]/gi, '');
}

/**
 * Re-serializes formatted segments back to legacy §-prefixed text for compact storage/logging.
 */
export function segmentsToLegacyText(segments: FormattedSegment[]): string {
  const hexToCode = new Map<string, string>();
  for (const [code, hex] of Object.entries(MC_COLOR_MAP)) {
    hexToCode.set(hex.toUpperCase(), code);
  }
  let out = '';
  for (const seg of segments) {
    if (!seg.text) continue;
    let prefix = '';
    if (seg.color) {
      const code = hexToCode.get(seg.color.toUpperCase());
      if (code) {
        prefix += `§${code}`;
      } else if (/^#[0-9a-f]{6}$/i.test(seg.color)) {
        prefix +=
          '§x' +
          seg.color
            .slice(1)
            .split('')
            .map((c) => `§${c}`)
            .join('');
      }
    }
    if (seg.bold) prefix += '§l';
    if (seg.italic) prefix += '§o';
    if (seg.underlined) prefix += '§n';
    if (seg.strikethrough) prefix += '§m';
    if (seg.obfuscated) prefix += '§k';
    out += prefix + seg.text + (prefix ? '§r' : '');
  }
  return out;
}
