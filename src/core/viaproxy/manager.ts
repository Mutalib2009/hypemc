import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ViaProxyInstanceInfo, ViaProxyStatus } from '../../shared/types.js';
import { logger } from '../logger.js';

const execFileAsync = promisify(execFile);

export interface JavaCheckResult {
  installed: boolean;
  rawVersion: string | null;
  major: number | null;
  warning: string | null;
}

export interface ViaProxyManagerOptions {
  jarPath: string;
  javaPath: string;
  workDir: string;
  idleTimeoutMs: number;
  startTimeoutMs: number;
  clientVersion: string;
}

interface ManagedInstance {
  key: string;
  targetHost: string;
  targetPort: number;
  targetVersion: string;
  clientVersion: string;
  localPort: number;
  workDir: string;
  process: ChildProcess | null;
  status: ViaProxyInstanceInfo['status'];
  activeBots: Set<string>;
  startedAt: number;
  lastError: string | null;
  idleTimer: NodeJS.Timeout | null;
  readyPromise: Promise<number> | null;
}

export interface BridgeResult {
  localHost: string;
  localPort: number;
  key: string;
  clientVersion: string;
}

export async function checkJavaInstallation(javaPath = 'java'): Promise<JavaCheckResult> {
  try {
    const { stdout, stderr } = await execFileAsync(javaPath, ['-version'], { timeout: 5000 });
    const output = `${stderr}\n${stdout}`.trim();
    const versionMatch = output.match(/version\s+"([^"]+)"/i);
    const rawVersion = versionMatch?.[1] ?? output.split('\n')[0] ?? 'unknown';

    let major: number | null = null;
    if (rawVersion.startsWith('1.')) {
      const m = rawVersion.match(/^1\.(\d+)/);
      major = m ? Number.parseInt(m[1]!, 10) : null;
    } else {
      const m = rawVersion.match(/^(\d+)/);
      major = m ? Number.parseInt(m[1]!, 10) : null;
    }

    let warning: string | null = null;
    if (major !== null && major < 17) {
      warning = `Tespit edilen Java ${major} çok eski. ViaProxy için en az Java 17 (26.3/26.4.1 için Java 25) gereklidir.`;
    } else if (major !== null && major < 25) {
      warning = `Java ${major} kurulu. ViaProxy temel olarak çalışabilir ancak Minecraft 26.3/26.4/26.4.1 uyumluluğu için Java 25 önerilir.`;
    }

    return {
      installed: true,
      rawVersion,
      major,
      warning,
    };
  } catch {
    return {
      installed: false,
      rawVersion: null,
      major: null,
      warning: 'Java bulunamadı! ViaProxy köprü modunu kullanmak için Java 21/25 (OpenJDK / Temurin) kurun.',
    };
  }
}

async function allocateFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const port = address.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Boş loopback port tahsis edilemedi')));
      }
    });
  });
}

async function waitForTcpPort(host: string, port: number, timeoutMs: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`ViaProxy başlatılırken beklenmedik şekilde kapandı (exit code: ${child.exitCode})`);
    }
    const open = await new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, 450);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(false);
      });
    });
    if (open) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`ViaProxy ${timeoutMs}ms içinde 127.0.0.1:${port} portunda hazır olmadı`);
}

function sanitizeKeySegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/** ViaProxy config (version 2). Strings are JSON-quoted so versions such as "26.4" stay strings in YAML. */
export function buildViaProxyConfig(localPort: number, host: string, port: number, version: string): string {
  return [
    'frontend:',
    `  bind-address: ${JSON.stringify(`127.0.0.1:${localPort}`)}`,
    '  online-mode: false',
    '  wildcard-domain-handling: NONE',
    'proxy:',
    '  allow-legacy-client-passthrough: true',
    '  chat-signing: false',
    '  simple-voice-chat-support: false',
    'backend:',
    `  address: ${JSON.stringify(`${host}:${port}`)}`,
    `  version: ${JSON.stringify(version.trim())}`,
    '  auth-method: NONE',
    'advanced:',
    '  ignore-protocol-translation-errors: false',
    'config-version: 2',
    '',
  ].join('\n');
}

export class ViaProxyManager extends EventEmitter {
  private readonly options: ViaProxyManagerOptions;
  private readonly instances = new Map<string, ManagedInstance>();
  private readonly pendingBridges = new Map<string, Promise<BridgeResult>>();
  private javaCache: JavaCheckResult | null = null;
  private shuttingDown = false;

  constructor(options: ViaProxyManagerOptions) {
    super();
    this.options = options;
  }

  public getJarPath(): string {
    return path.resolve(this.options.jarPath);
  }

  public isJarPresent(): boolean {
    try {
      const stat = fs.statSync(this.getJarPath());
      return stat.isFile() && stat.size > 1024;
    } catch {
      return false;
    }
  }

  public async refreshJavaCheck(): Promise<JavaCheckResult> {
    this.javaCache = await checkJavaInstallation(this.options.javaPath);
    return this.javaCache;
  }

  public async getStatus(): Promise<ViaProxyStatus> {
    const java = this.javaCache ?? (await this.refreshJavaCheck());
    const jarExists = this.isJarPresent();
    const list: ViaProxyInstanceInfo[] = [...this.instances.values()].map((inst) => ({
      key: inst.key,
      targetHost: inst.targetHost,
      targetPort: inst.targetPort,
      targetVersion: inst.targetVersion,
      clientVersion: inst.clientVersion,
      localPort: inst.localPort,
      pid: inst.process?.pid ?? null,
      status: inst.status,
      activeBots: inst.activeBots.size,
      startedAt: inst.startedAt,
      lastError: inst.lastError,
    }));

    const hasRunning = list.some((i) => i.status === 'ready' || i.status === 'starting');
    let overallStatus: ViaProxyStatus['overallStatus'] = 'missing';
    if (jarExists && java.installed) {
      overallStatus = hasRunning ? 'running' : list.length > 0 ? 'stopped' : 'ready';
    }

    return {
      available: jarExists && java.installed,
      jarExists,
      jarPath: this.getJarPath(),
      javaInstalled: java.installed,
      javaVersion: java.rawVersion,
      javaMajor: java.major,
      javaWarning: java.warning,
      overallStatus,
      instances: list,
    };
  }

  public emitStatus(): void {
    void this.getStatus().then((status) => this.emit('status', status));
  }

  private scheduleIdleShutdown(instance: ManagedInstance): void {
    if (instance.idleTimer) return;
    instance.idleTimer = setTimeout(() => {
      instance.idleTimer = null;
      if (instance.activeBots.size === 0) {
        logger.info('viaproxy', `Boşta kalan ViaProxy köprüsü kapatılıyor: ${instance.key}`);
        void this.stopInstance(instance.key);
      }
    }, this.options.idleTimeoutMs);
  }

  /**
   * Acquires (or reuses) a shared ViaProxy bridge for the (targetHost, targetPort, targetVersion) tuple.
   */
  public async acquireBridge(params: {
    botId: string;
    targetHost: string;
    targetPort: number;
    targetVersion: string;
    authMode: 'offline' | 'microsoft';
  }): Promise<BridgeResult> {
    if (this.shuttingDown) {
      throw new Error('Sistem kapatılıyor; yeni ViaProxy köprüsü açılamaz');
    }

    const java = this.javaCache ?? (await this.refreshJavaCheck());
    if (!java.installed) {
      throw new Error(
        'Java kurulu değil. ViaProxy köprü modunu kullanmak için OpenJDK 21/25 kurun veya NATIVE destekli bir sürüm seçin.'
      );
    }

    const jarPath = this.getJarPath();
    if (!this.isJarPresent()) {
      throw new Error(
        `ViaProxy.jar bulunamadı (${jarPath}). "npm run viaproxy:download" komutunu çalıştırın veya HUD > Sürüm Motoru ekranından indirin.`
      );
    }

    const key = `${params.targetHost.toLowerCase()}:${params.targetPort}@${params.targetVersion}`;

    // Another acquire for the same key may still be spawning its JVM. Wait for it instead of spawning twice.
    const pending = this.pendingBridges.get(key);
    if (pending) {
      const bridge = await pending;
      const inst = this.instances.get(key);
      if (inst && inst.status !== 'stopping' && inst.status !== 'stopped') {
        if (inst.idleTimer) {
          clearTimeout(inst.idleTimer);
          inst.idleTimer = null;
        }
        inst.activeBots.add(params.botId);
        this.emitStatus();
      }
      return bridge;
    }

    const existing = this.instances.get(key);
    if (existing && (existing.status === 'ready' || existing.status === 'starting')) {
      if (existing.idleTimer) {
        clearTimeout(existing.idleTimer);
        existing.idleTimer = null;
      }
      existing.activeBots.add(params.botId);
      if (existing.readyPromise) {
        await existing.readyPromise.catch((err: unknown) => {
          throw err instanceof Error ? err : new Error(String(err));
        });
      }
      this.emitStatus();
      return {
        localHost: '127.0.0.1',
        localPort: existing.localPort,
        key,
        clientVersion: existing.clientVersion,
      };
    }
    if (existing) {
      // Clean up a dead/errored instance before reusing the key.
      await this.stopInstance(key);
    }

    const startPromise = this.startBridgeInstance(params, key, jarPath);
    this.pendingBridges.set(key, startPromise);
    try {
      return await startPromise;
    } finally {
      if (this.pendingBridges.get(key) === startPromise) {
        this.pendingBridges.delete(key);
      }
    }
  }

  private async startBridgeInstance(
    params: { botId: string; targetHost: string; targetPort: number; targetVersion: string },
    key: string,
    jarPath: string
  ): Promise<BridgeResult> {
    const localPort = await allocateFreeLoopbackPort();
    const instDir = path.resolve(this.options.workDir, 'instances', sanitizeKeySegment(key));
    fs.mkdirSync(instDir, { recursive: true });

    const configPath = path.join(instDir, 'viaproxy.yml');
    fs.writeFileSync(
      configPath,
      buildViaProxyConfig(localPort, params.targetHost, params.targetPort, params.targetVersion),
      'utf8'
    );

    const instance: ManagedInstance = {
      key,
      targetHost: params.targetHost,
      targetPort: params.targetPort,
      targetVersion: params.targetVersion,
      clientVersion: this.options.clientVersion,
      localPort,
      workDir: instDir,
      process: null,
      status: 'starting',
      activeBots: new Set([params.botId]),
      startedAt: Date.now(),
      lastError: null,
      idleTimer: null,
      readyPromise: null,
    };

    this.instances.set(key, instance);
    logger.info(
      'viaproxy',
      `ViaProxy köprüsü başlatılıyor: 127.0.0.1:${localPort} -> ${params.targetHost}:${params.targetPort} (${params.targetVersion})`
    );
    this.emitStatus();

    // Config mode, not CLI mode: ViaProxy's CLI parser reads names like "26.4" or "1.5" as numbers and crashes.
    const args = ['-Xms128m', '-Xmx512m', '-jar', jarPath, 'config', configPath];

    const child = spawn(this.options.javaPath, args, {
      cwd: instDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    instance.process = child;

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (!text) return;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          logger.debug('viaproxy', `[${params.targetVersion}:${localPort}] ${line.trim()}`);
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (!text) return;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          logger.warn('viaproxy', `[${params.targetVersion}:${localPort}] ${line.trim()}`);
        }
      }
    });

    child.on('error', (err) => {
      instance.status = 'error';
      instance.lastError = err.message;
      logger.error('viaproxy', `ViaProxy süreç hatası (${key}): ${err.message}`);
      this.emitStatus();
    });

    child.on('exit', (code, signal) => {
      const wasExpected = instance.status === 'stopping' || this.shuttingDown;
      instance.process = null;
      if (instance.idleTimer) {
        clearTimeout(instance.idleTimer);
        instance.idleTimer = null;
      }
      if (wasExpected) {
        instance.status = 'stopped';
        // Only remove the map entry if it still points to this instance (a newer one may share the key).
        if (this.instances.get(key) === instance) {
          this.instances.delete(key);
        }
        logger.info('viaproxy', `ViaProxy köprüsü kapatıldı: ${key}`);
      } else {
        instance.status = 'error';
        instance.lastError = `Beklenmedik kapanış (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
        logger.error('viaproxy', `ViaProxy beklenmedik şekilde kapandı (${key}): ${instance.lastError}`);
      }
      this.emitStatus();
    });

    instance.readyPromise = waitForTcpPort('127.0.0.1', localPort, this.options.startTimeoutMs, child)
      .then(() => {
        instance.status = 'ready';
        instance.lastError = null;
        logger.info('viaproxy', `ViaProxy köprüsü hazır: 127.0.0.1:${localPort} (${params.targetVersion})`);
        // Bot may have released the bridge while the JVM was still starting.
        if (instance.activeBots.size === 0) {
          this.scheduleIdleShutdown(instance);
        }
        this.emitStatus();
        return localPort;
      })
      .catch(async (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        instance.status = 'error';
        instance.lastError = msg;
        logger.error('viaproxy', `ViaProxy başlatma hatası (${key}): ${msg}`);
        await this.stopInstance(key);
        throw new Error(msg);
      });

    await instance.readyPromise;
    return {
      localHost: '127.0.0.1',
      localPort,
      key,
      clientVersion: instance.clientVersion,
    };
  }

  public releaseBridge(botId: string, key: string): void {
    const inst = this.instances.get(key);
    if (!inst) return;
    inst.activeBots.delete(botId);

    if (inst.activeBots.size === 0 && inst.status === 'ready') {
      this.scheduleIdleShutdown(inst);
    }
    this.emitStatus();
  }

  public async stopInstance(key: string): Promise<void> {
    const inst = this.instances.get(key);
    if (!inst) return;
    if (inst.idleTimer) {
      clearTimeout(inst.idleTimer);
      inst.idleTimer = null;
    }
    inst.status = 'stopping';
    const child = inst.process;
    if (!child || child.exitCode !== null) {
      this.instances.delete(key);
      this.emitStatus();
      return;
    }

    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 4000);

      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });

      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });

    this.instances.delete(key);
    this.emitStatus();
  }

  public async shutdownAll(): Promise<void> {
    this.shuttingDown = true;
    const keys = [...this.instances.keys()];
    await Promise.allSettled(keys.map((k) => this.stopInstance(k)));
    logger.info('viaproxy', 'Tüm ViaProxy süreçleri temiz şekilde kapatıldı.');
  }
}
