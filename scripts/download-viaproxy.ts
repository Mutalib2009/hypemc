import path from 'node:path';
import { downloadLatestViaProxy } from '../src/core/viaproxy/downloader.js';

const target = process.env.VIAPROXY_JAR_PATH ?? path.resolve('data/viaproxy/ViaProxy.jar');

console.log(`ViaVersion/ViaProxy son sürümü indiriliyor -> ${target}`);
try {
  const result = await downloadLatestViaProxy(target);
  console.log(
    `[OK] İndirildi: ${result.assetName} (${result.version}) — ${(result.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
  );
  console.log(`     Konum: ${result.jarPath}`);
} catch (err) {
  console.error('[HATA] ViaProxy indirilemedi:', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
