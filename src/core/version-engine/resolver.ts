import type { ConnectionMode, PingResult, VersionPreference } from '../../shared/types.js';
import { getProtocolRegistry, ProtocolRegistry } from './registry.js';
import { resolveMinecraftSrv } from './srv.js';
import { pingMinecraftServerRaw } from './slp.js';

export interface VersionDecision {
  targetHost: string;
  targetPort: number;
  srvUsed: boolean;
  detectedVersion: string | null;
  selectedVersion: string;
  selectedProtocol: number | null;
  mode: ConnectionMode;
  fallbackChain: string[];
  ping: PingResult | null;
  warnings: string[];
}

export interface PureDecisionInput {
  protocol: number | null;
  versionName: string;
  legacyPing?: boolean;
  registry?: ProtocolRegistry;
}

export interface PureDecisionOutput {
  detectedVersion: string | null;
  recommendedVersion: string;
  recommendedMode: ConnectionMode;
  versionRangeDetected: boolean;
  candidateVersions: string[];
  warnings: string[];
}

/**
 * Pure, testable version decision logic.
 * - Matches exact protocol ID first (779 -> 26.4.1, 778 -> 26.4; never conflated).
 * - Handles proxy range strings (e.g. "Velocity 1.8-26.4.1") by picking the highest stable NATIVE version
 *   in range if available, otherwise the best ViaProxy version.
 */
export function decideVersionFromPing(input: PureDecisionInput): PureDecisionOutput {
  const registry = input.registry ?? getProtocolRegistry();
  const warnings: string[] = [];
  const bannerInfo = registry.extractVersionsFromBanner(input.versionName);
  const stableNativePriority = registry.getRecommendedStableNativeVersions();

  let detectedVersion: string | null = null;
  if (typeof input.protocol === 'number' && input.protocol > 0) {
    const exact = registry.getByProtocol(input.protocol, Boolean(input.legacyPing));
    if (exact) {
      detectedVersion = exact.version;
    } else {
      warnings.push(`Bilinmeyen protokol numarası: ${input.protocol} (${input.versionName}).`);
    }
  }

  // If server reports a multi-version proxy banner (e.g., "1.8-26.4.1")
  if (bannerInfo.isRange && bannerInfo.versions.length > 0) {
    const candidateVersions: string[] = [];

    // 1. Prefer highest stable native version present in range (avoids unnecessary JVM bridge)
    for (const stable of stableNativePriority) {
      if (bannerInfo.versions.includes(stable) && !candidateVersions.includes(stable)) {
        candidateVersions.push(stable);
      }
    }
    // 2. Include exact protocol match as fallback
    if (detectedVersion && !candidateVersions.includes(detectedVersion)) {
      candidateVersions.push(detectedVersion);
    }
    // 3. Include newest versions inside banner
    for (const v of bannerInfo.versions) {
      if (!candidateVersions.includes(v)) {
        candidateVersions.push(v);
      }
    }

    const recommendedVersion = candidateVersions[0] ?? detectedVersion ?? '1.21.4';
    const recommendedMode = registry.getConnectionMode(recommendedVersion);
    if (detectedVersion && detectedVersion !== recommendedVersion) {
      warnings.push(
        `Çoklu sürüm proxy aralığı algılandı ("${input.versionName}"). En kararlı uyumlu sürüm olarak ${recommendedVersion} (${recommendedMode}) seçildi.`
      );
    }

    return {
      detectedVersion: detectedVersion ?? bannerInfo.versions[0] ?? null,
      recommendedVersion,
      recommendedMode,
      versionRangeDetected: true,
      candidateVersions: candidateVersions.slice(0, 6),
      warnings,
    };
  }

  // Exact single-version server match
  if (detectedVersion) {
    const mode = registry.getConnectionMode(detectedVersion);
    const entry = registry.getByVersion(detectedVersion);
    if (entry?.requiresJava25) {
      warnings.push(`${detectedVersion} (protokol ${entry.protocol}) ViaProxy köprüsü ve modern Java (Java 25 önerilir) gerektirir.`);
    }
    const candidates = [detectedVersion];
    // For protocol 779 (26.4.1) DO NOT add 26.4 (778) as an automatic same-protocol fallback!
    if (detectedVersion === '26.4.1') {
      warnings.push('26.4.1 (protokol 779) ile 26.4 (protokol 778) birbirine uyumsuzdur; ayrı köprü profili kullanılır.');
    }
    return {
      detectedVersion,
      recommendedVersion: detectedVersion,
      recommendedMode: mode,
      versionRangeDetected: false,
      candidateVersions: candidates,
      warnings,
    };
  }

  // Banner version fallback when protocol ID is unknown/custom (e.g. Velocity returning -1)
  if (bannerInfo.versions.length > 0) {
    const picked = bannerInfo.versions[0]!;
    return {
      detectedVersion: picked,
      recommendedVersion: picked,
      recommendedMode: registry.getConnectionMode(picked),
      versionRangeDetected: bannerInfo.versions.length > 1,
      candidateVersions: bannerInfo.versions.slice(0, 4),
      warnings,
    };
  }

  // Ultimate fallback: safe native version, or ViaProxy if server appears newer than 26.1
  const fallback = input.protocol && input.protocol > 775 ? '26.4.1' : '1.21.4';
  const mode = registry.getConnectionMode(fallback);
  warnings.push(`Sürüm kesin olarak eşleştirilemedi; yedek olarak ${fallback} (${mode}) önerildi.`);
  return {
    detectedVersion: null,
    recommendedVersion: fallback,
    recommendedMode: mode,
    versionRangeDetected: false,
    candidateVersions: [fallback, '1.21.4', '1.20.4'].filter((v, i, a) => a.indexOf(v) === i),
    warnings,
  };
}

/**
 * Full SRV + SLP server inspection used by both HUD "Ping'le & Test Et" and AUTO connect.
 */
export async function pingAndInspectServer(
  host: string,
  port = 25565,
  timeoutMs = 6000,
  registry: ProtocolRegistry = getProtocolRegistry()
): Promise<PingResult> {
  const srv = await resolveMinecraftSrv(host, port, Math.min(2500, timeoutMs));
  const raw = await pingMinecraftServerRaw(srv.host, srv.port, timeoutMs);
  const decision = decideVersionFromPing({
    protocol: raw.protocol,
    versionName: raw.versionName,
    legacyPing: raw.legacyPing,
    registry,
  });

  return {
    inputHost: host,
    inputPort: port,
    resolvedHost: srv.host,
    resolvedPort: srv.port,
    srvUsed: srv.srvUsed,
    latencyMs: raw.latencyMs,
    protocol: raw.protocol,
    versionName: raw.versionName,
    motdRaw: raw.motdRaw,
    motdPlain: raw.motdPlain,
    playersOnline: raw.playersOnline,
    playersMax: raw.playersMax,
    favicon: raw.favicon,
    legacyPing: raw.legacyPing,
    detectedVersion: decision.detectedVersion,
    recommendedVersion: decision.recommendedVersion,
    recommendedMode: decision.recommendedMode,
    versionRangeDetected: decision.versionRangeDetected,
    candidateVersions: decision.candidateVersions,
    warnings: decision.warnings,
    timestamp: Date.now(),
  };
}

/**
 * Builds a bounded fallback chain (max 3 attempts) from a preferred version and ping result.
 * Strictly prevents 26.4 (778) <-> 26.4.1 (779) conflation.
 */
export function buildFallbackChain(
  selectedVersion: string,
  ping: PingResult | null,
  maxAttempts = 3,
  registry: ProtocolRegistry = getProtocolRegistry()
): string[] {
  const limit = Math.max(1, Math.min(3, maxAttempts));
  const chain: string[] = [selectedVersion];

  if (ping?.versionRangeDetected) {
    for (const candidate of ping.candidateVersions) {
      if (!chain.includes(candidate)) {
        chain.push(candidate);
      }
    }
  }

  // Only allow safe cross-version fallback for native proxies, never between 26.4 and 26.4.1
  if (selectedVersion !== '26.4.1' && selectedVersion !== '26.4') {
    for (const stable of ['1.21.4', '1.20.4', '1.20.1']) {
      if (ping?.versionRangeDetected && !chain.includes(stable) && registry.isNativeSupported(stable)) {
        chain.push(stable);
      }
    }
  }

  return chain.slice(0, limit);
}

/**
 * Resolves the connection plan for either AUTO or manually locked version preference.
 */
export async function resolveConnectionPlan(
  host: string,
  port: number,
  versionPreference: VersionPreference,
  maxFallbackAttempts = 3,
  registry: ProtocolRegistry = getProtocolRegistry()
): Promise<VersionDecision> {
  const warnings: string[] = [];

  if (versionPreference !== 'AUTO') {
    const srv = await resolveMinecraftSrv(host, port, 2500);
    const entry = registry.getByVersion(versionPreference);
    const mode = entry ? entry.mode : 'VIAPROXY';
    if (!entry) {
      warnings.push(`"${versionPreference}" kayıt tablosunda bulunamadı; ViaProxy köprüsü denenecek.`);
    } else if (entry.requiresJava25) {
      warnings.push(`${entry.version} (protokol ${entry.protocol}) için ViaProxy ve modern Java (Java 25 önerilir) gereklidir.`);
    }
    return {
      targetHost: srv.host,
      targetPort: srv.port,
      srvUsed: srv.srvUsed,
      detectedVersion: entry?.version ?? versionPreference,
      selectedVersion: entry?.version ?? versionPreference,
      selectedProtocol: entry?.protocol ?? null,
      mode,
      fallbackChain: [entry?.version ?? versionPreference],
      ping: null,
      warnings,
    };
  }

  const ping = await pingAndInspectServer(host, port, 6000, registry);
  const selectedEntry = registry.getByVersion(ping.recommendedVersion);
  const fallbackChain = buildFallbackChain(ping.recommendedVersion, ping, maxFallbackAttempts, registry);

  return {
    targetHost: ping.resolvedHost,
    targetPort: ping.resolvedPort,
    srvUsed: ping.srvUsed,
    detectedVersion: ping.detectedVersion,
    selectedVersion: ping.recommendedVersion,
    selectedProtocol: selectedEntry?.protocol ?? ping.protocol,
    mode: ping.recommendedMode,
    fallbackChain,
    ping,
    warnings: [...ping.warnings],
  };
}

export function isProtocolMismatchError(errorMessage: string): boolean {
  return /(outdated client|outdated server|unsupported protocol|unknown packet|partialreaderror|bad packet|invalid packet|protocol|handshake|compression|encryption|client is outdated|server is outdated)/i.test(
    errorMessage
  );
}
