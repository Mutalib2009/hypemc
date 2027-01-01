import path from 'node:path';
import { runDoctorReport } from '../src/core/doctor.js';

const report = await runDoctorReport({
  host: process.env.HOST ?? '127.0.0.1',
  panelTokenEnabled: Boolean(process.env.PANEL_TOKEN && process.env.PANEL_TOKEN.length >= 8),
  javaPath: process.env.VIAPROXY_JAVA_PATH ?? 'java',
  jarPath: process.env.VIAPROXY_JAR_PATH ?? path.resolve('data/viaproxy/ViaProxy.jar'),
  dbPath: path.resolve(process.env.DATA_DIR ?? './data', 'hypemc.sqlite'),
});

console.log('\n=== HypeMC Ultimate — Sistem Sağlık Raporu (Doctor) ===');
console.log(`Platform: ${report.platform} | Node: ${report.nodeVersion}`);
console.log('');
for (const check of report.checks) {
  const badge = check.status === 'ok' ? '[OK]  ' : check.status === 'warn' ? '[WARN]' : '[ERR] ';
  console.log(`${badge} ${check.label}: ${check.detail}`);
  if (check.remediation) {
    console.log(`       ↳ Öneri: ${check.remediation}`);
  }
}
console.log('');
console.log(report.healthy ? 'Sonuç: Sistem çalıştırmaya hazır.' : 'Sonuç: Kritik hataları giderin.');
process.exit(report.healthy ? 0 : 1);
