import fs from 'node:fs';
import path from 'node:path';
import type { DoctorCheck, DoctorReport } from '../shared/types.js';
import { checkJavaInstallation } from './viaproxy/manager.js';
import { getProtocolRegistry } from './version-engine/registry.js';

export interface DoctorOptions {
  host: string;
  panelTokenEnabled: boolean;
  javaPath: string;
  jarPath: string;
  dbPath: string;
}

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export async function runDoctorReport(options: DoctorOptions): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];

  // 1. Node.js version
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  checks.push({
    id: 'node',
    label: 'Node.js Çalışma Zamanı',
    status: nodeMajor >= 22 ? 'ok' : nodeMajor >= 20 ? 'warn' : 'error',
    detail: `v${process.versions.node}`,
    remediation: nodeMajor >= 22 ? undefined : 'Node.js 22 LTS veya üzeri önerilir.',
  });

  // 2. Protocol registry
  try {
    const summary = getProtocolRegistry().getSummary();
    checks.push({
      id: 'registry',
      label: 'Protokol Kayıt Tablosu',
      status: 'ok',
      detail: `${summary.totalVersions} sürüm (${summary.nativeCount} NATIVE / ${summary.viaProxyCount} VIAPROXY) - Güncelleme: ${summary.updatedAt}`,
    });
  } catch (err) {
    checks.push({
      id: 'registry',
      label: 'Protokol Kayıt Tablosu',
      status: 'error',
      detail: err instanceof Error ? err.message : String(err),
      remediation: 'config/protocol-registry.json dosyasının geçerli olduğundan emin olun.',
    });
  }

  // 3. Java runtime
  const java = await checkJavaInstallation(options.javaPath);
  const meetsModern = java.installed && (java.major ?? 0) >= 25;
  checks.push({
    id: 'java',
    label: 'Java (ViaProxy Köprüsü)',
    status: !java.installed ? 'warn' : meetsModern ? 'ok' : (java.major ?? 0) >= 17 ? 'warn' : 'error',
    detail: java.installed ? `${java.rawVersion} (major: ${java.major ?? '?'})` : 'Bulunamadı',
    remediation: !java.installed
      ? 'ViaProxy (26.2 / 26.3 / 26.4 / 26.4.1 / 1.7.x) için OpenJDK 25 kurun. NATIVE sürümler (1.8-26.1) Java olmadan çalışır.'
      : meetsModern
      ? undefined
      : '26.3 / 26.4 / 26.4.1 sunucularında tam uyumluluk için Java 25 önerilir.',
  });

  // 4. ViaProxy JAR
  const absJar = path.resolve(options.jarPath);
  let jarFound = false;
  let jarSize: number | null = null;
  try {
    const stat = fs.statSync(absJar);
    if (stat.isFile() && stat.size > 1024) {
      jarFound = true;
      jarSize = stat.size;
    }
  } catch {
    jarFound = false;
  }

  checks.push({
    id: 'viaproxy_jar',
    label: 'ViaProxy.jar',
    status: jarFound ? 'ok' : 'warn',
    detail: jarFound
      ? `${absJar} (${((jarSize ?? 0) / (1024 * 1024)).toFixed(2)} MB)`
      : `Eksik (${absJar})`,
    remediation: jarFound
      ? undefined
      : 'Kurmak için "npm run viaproxy:download" komutunu çalıştırın veya HUD > Sürüm Motoru sayfasından indirin.',
  });

  // 5. Database directory writability
  const absDb = path.resolve(options.dbPath);
  let dbOk = false;
  try {
    fs.mkdirSync(path.dirname(absDb), { recursive: true });
    fs.accessSync(path.dirname(absDb), fs.constants.W_OK);
    dbOk = true;
  } catch {
    dbOk = false;
  }
  checks.push({
    id: 'database',
    label: 'SQLite Veri Dizini',
    status: dbOk ? 'ok' : 'error',
    detail: dbOk ? `Yazılabilir (${absDb})` : `Yazılamıyor (${absDb})`,
    remediation: dbOk ? undefined : 'DATA_DIR dizin izinlerini kontrol edin.',
  });

  // 6. Security binding
  const exposedWithoutToken = !isLoopbackHost(options.host) && !options.panelTokenEnabled;
  checks.push({
    id: 'security',
    label: 'Ağ Güvenliği',
    status: exposedWithoutToken ? 'error' : options.panelTokenEnabled ? 'ok' : 'ok',
    detail: exposedWithoutToken
      ? `${options.host} dış ağa açık ve PANEL_TOKEN ayarlı değil!`
      : options.panelTokenEnabled
      ? `${options.host} (API token koruması aktif)`
      : `${options.host} (yalnızca yerel loopback)`,
    remediation: exposedWithoutToken
      ? '.env dosyasında PANEL_TOKEN belirleyin veya HOST=127.0.0.1 kullanın.'
      : undefined,
  });

  const healthy = !checks.some((c) => c.status === 'error');
  return {
    timestamp: Date.now(),
    healthy,
    nodeVersion: `v${process.versions.node}`,
    platform: `${process.platform}/${process.arch}`,
    java: {
      found: java.installed,
      rawVersion: java.rawVersion,
      major: java.major,
      meetsModernRequirement: meetsModern,
    },
    viaproxy: {
      jarFound,
      jarPath: absJar,
      sizeBytes: jarSize,
    },
    database: {
      ok: dbOk,
      path: absDb,
    },
    security: {
      host: options.host,
      panelTokenEnabled: options.panelTokenEnabled,
      exposedWithoutToken,
    },
    checks,
  };
}
