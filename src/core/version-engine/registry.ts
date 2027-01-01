import fs from 'node:fs';
import path from 'node:path';
import type { ConnectionMode, ProtocolEntry, ProtocolRegistryFile } from '../../shared/types.js';

const DEFAULT_REGISTRY_PATH = path.resolve(process.cwd(), 'config', 'protocol-registry.json');

export function compareMcVersions(a: string, b: string): number {
  const pa = a.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const pb = b.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export class ProtocolRegistry {
  private readonly data: ProtocolRegistryFile;
  private readonly byVersion = new Map<string, ProtocolEntry>();
  private readonly byProtocolModern = new Map<number, ProtocolEntry[]>();
  private readonly byProtocolLegacy = new Map<number, ProtocolEntry[]>();
  private readonly orderedEntries: ProtocolEntry[];

  constructor(filePath: string = DEFAULT_REGISTRY_PATH) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as ProtocolRegistryFile;
    this.data = parsed;
    this.orderedEntries = [...parsed.entries].sort((a, b) => compareMcVersions(b.version, a.version));

    for (const entry of this.orderedEntries) {
      this.byVersion.set(entry.version.toLowerCase(), entry);
      if (entry.aliases) {
        for (const alias of entry.aliases) {
          if (!this.byVersion.has(alias.toLowerCase())) {
            this.byVersion.set(alias.toLowerCase(), entry);
          }
        }
      }

      const targetMap = entry.legacy ? this.byProtocolLegacy : this.byProtocolModern;
      const list = targetMap.get(entry.protocol) ?? [];
      list.push(entry);
      targetMap.set(entry.protocol, list);
    }
  }

  public getUpdatedAt(): string {
    return this.data.updatedAt;
  }

  public getDefaultViaProxyClientVersion(): string {
    return this.data.defaultViaProxyClientVersion;
  }

  public getRecommendedStableNativeVersions(): string[] {
    return [...this.data.recommendedStableNativeVersions];
  }

  public getAllEntries(): ProtocolEntry[] {
    return [...this.orderedEntries];
  }

  public getSummary(): { totalVersions: number; nativeCount: number; viaProxyCount: number; updatedAt: string } {
    let nativeCount = 0;
    let viaProxyCount = 0;
    for (const e of this.orderedEntries) {
      if (e.mode === 'NATIVE') nativeCount++;
      else viaProxyCount++;
    }
    return {
      totalVersions: this.orderedEntries.length,
      nativeCount,
      viaProxyCount,
      updatedAt: this.data.updatedAt,
    };
  }

  public getByVersion(version: string): ProtocolEntry | undefined {
    return this.byVersion.get(version.trim().toLowerCase());
  }

  /**
   * Resolves a protocol ID to its exact registry entry.
   * Crucially, protocol 779 (26.4.1) and 778 (26.4) remain completely distinct.
   * When legacy flag is false, modern protocol numbering (post-1.7) is preferred
   * so protocol 47 resolves to 1.8.9 rather than 1.4.2.
   */
  public getByProtocol(protocol: number, preferLegacy = false): ProtocolEntry | undefined {
    if (preferLegacy) {
      return this.byProtocolLegacy.get(protocol)?.[0] ?? this.byProtocolModern.get(protocol)?.[0];
    }
    return this.byProtocolModern.get(protocol)?.[0] ?? this.byProtocolLegacy.get(protocol)?.[0];
  }

  public getAllByProtocol(protocol: number, preferLegacy = false): ProtocolEntry[] {
    if (preferLegacy) {
      return [...(this.byProtocolLegacy.get(protocol) ?? [])];
    }
    return [...(this.byProtocolModern.get(protocol) ?? [])];
  }

  public getConnectionMode(version: string): ConnectionMode {
    const entry = this.getByVersion(version);
    if (entry) return entry.mode;
    return 'VIAPROXY';
  }

  public isNativeSupported(version: string): boolean {
    const entry = this.getByVersion(version);
    return entry?.mode === 'NATIVE';
  }

  public requiresJava25(version: string): boolean {
    const entry = this.getByVersion(version);
    return Boolean(entry?.requiresJava25);
  }

  /**
   * Finds all entries inside a semantic version range [minVersion, maxVersion].
   */
  public getEntriesInRange(minVersion: string, maxVersion: string): ProtocolEntry[] {
    const low = compareMcVersions(minVersion, maxVersion) <= 0 ? minVersion : maxVersion;
    const high = compareMcVersions(minVersion, maxVersion) <= 0 ? maxVersion : minVersion;
    return this.orderedEntries.filter(
      (e) => compareMcVersions(e.version, low) >= 0 && compareMcVersions(e.version, high) <= 0
    );
  }

  /**
   * Extracts exact version numbers mentioned in a server version banner (e.g. "Paper 1.21.4", "Velocity 1.8-26.4.1").
   */
  public extractVersionsFromBanner(banner: string): { versions: string[]; isRange: boolean } {
    const cleaned = banner.trim();
    if (!cleaned) return { versions: [], isRange: false };

    // Range pattern like "1.8-26.4.1", "1.16.5 - 1.21.4", "1.8.x-1.21.x"
    const rangeRe = /(\d+\.\d+(?:\.(?:\d+|x))?)\s*[-–~to]+\s*(\d+\.\d+(?:\.(?:\d+|x))?)/gi;
    const rangeMatches = [...cleaned.matchAll(rangeRe)];
    if (rangeMatches.length > 0) {
      const m = rangeMatches[0]!;
      const startRaw = m[1]!.replace(/\.x$/i, '.0');
      const endRaw = m[2]!.replace(/\.x$/i, '.99');
      const inRange = this.getEntriesInRange(startRaw, endRaw);
      if (inRange.length > 0) {
        return { versions: inRange.map((e) => e.version), isRange: true };
      }
    }

    // Individual version tokens
    const tokenRe = /\b(\d+\.\d+(?:\.\d+)?)\b/g;
    const found: string[] = [];
    for (const m of cleaned.matchAll(tokenRe)) {
      const token = m[1]!;
      const exact = this.getByVersion(token);
      if (exact && !found.includes(exact.version)) {
        found.push(exact.version);
      }
    }

    return {
      versions: found,
      isRange: /[-–~]|,|\/|\s+x\s*|\.\s*x/i.test(cleaned) || found.length > 1,
    };
  }
}

let cachedRegistry: ProtocolRegistry | null = null;

export function getProtocolRegistry(): ProtocolRegistry {
  if (!cachedRegistry) {
    cachedRegistry = new ProtocolRegistry();
  }
  return cachedRegistry;
}
