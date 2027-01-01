import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

export interface ViaProxyDownloadResult {
  version: string;
  assetName: string;
  jarPath: string;
  sizeBytes: number;
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubReleaseResponse {
  tag_name: string;
  assets: GitHubReleaseAsset[];
}

const GITHUB_LATEST_RELEASE_API = 'https://api.github.com/repos/ViaVersion/ViaProxy/releases/latest';

/**
 * Downloads the latest ViaProxy JAR from the official ViaVersion/ViaProxy GitHub release.
 * Writes atomically to a temporary file before renaming to avoid corrupted JARs.
 */
export async function downloadLatestViaProxy(targetJarPath: string): Promise<ViaProxyDownloadResult> {
  const absJarPath = path.resolve(targetJarPath);
  fs.mkdirSync(path.dirname(absJarPath), { recursive: true });

  const metaRes = await fetch(GITHUB_LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'hypemc-ultimate/2.0',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!metaRes.ok) {
    throw new Error(`GitHub Releases API hatası: HTTP ${metaRes.status} ${metaRes.statusText}`);
  }

  const release = (await metaRes.json()) as GitHubReleaseResponse;
  const jarAsset = release.assets.find(
    (a) => a.name.toLowerCase().endsWith('.jar') && !a.name.toLowerCase().includes('sources') && !a.name.toLowerCase().includes('javadoc')
  );

  if (!jarAsset) {
    throw new Error(`ViaProxy ${release.tag_name} sürümünde indirilebilir .jar dosyası bulunamadı.`);
  }

  const dlRes = await fetch(jarAsset.browser_download_url, {
    headers: { 'User-Agent': 'hypemc-ultimate/2.0' },
    signal: AbortSignal.timeout(120000),
  });

  if (!dlRes.ok || !dlRes.body) {
    throw new Error(`ViaProxy indirilemedi: HTTP ${dlRes.status} ${dlRes.statusText}`);
  }

  const tmpPath = `${absJarPath}.download.tmp`;
  try {
    const fileStream = fs.createWriteStream(tmpPath);
    await pipeline(Readable.fromWeb(dlRes.body as Parameters<typeof Readable.fromWeb>[0]), fileStream);

    const stat = fs.statSync(tmpPath);
    if (stat.size < 1024 * 100) {
      throw new Error(`İndirilen ViaProxy dosyası beklenenden küçük (${stat.size} byte).`);
    }

    fs.renameSync(tmpPath, absJarPath);
    return {
      version: release.tag_name,
      assetName: jarAsset.name,
      jarPath: absJarPath,
      sizeBytes: stat.size,
    };
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}
