import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyRequest } from 'fastify';
import cors, { type FastifyCorsOptions } from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { NotificationService } from '../core/automation/notifier.js';
import { RulesEngine } from '../core/automation/rules-engine.js';
import { BotManager } from '../core/bot/bot-manager.js';
import { logger } from '../core/logger.js';
import { AppDatabase } from '../core/storage/database.js';
import { ViaProxyManager } from '../core/viaproxy/manager.js';
import { loadServerConfig } from './config.js';
import { registerApiRoutes } from './routes.js';
import { createAuthGuard } from './security.js';
import { WsHub } from './ws-hub.js';

function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const h = url.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

async function bootstrap() {
  const config = loadServerConfig();
  logger.setMaxBufferSize(config.logBufferSize);

  // Safety net: isolate any stray mineflayer / socket async errors from killing the manager
  process.on('uncaughtException', (err) => {
    logger.error('error', `Yakalanmayan istisna (izole edildi): ${err.message}`);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('error', `Yakalanmayan Promise reddi (izole edildi): ${reason instanceof Error ? reason.message : String(reason)}`);
  });

  const db = new AppDatabase(config.dbPath);
  logger.on('entry', (entry) => {
    try {
      db.appendEventLog(entry);
    } catch {
      // never fail logging pipeline
    }
  });

  const viaProxy = new ViaProxyManager({
    jarPath: config.viaProxyJarPath,
    javaPath: config.viaProxyJavaPath,
    workDir: config.viaProxyWorkDir,
    idleTimeoutMs: config.viaProxyIdleTimeoutMs,
    startTimeoutMs: config.viaProxyStartTimeoutMs,
    clientVersion: config.viaProxyClientVersion,
  });

  const javaStatus = await viaProxy.refreshJavaCheck();
  logger.info(
    'viaproxy',
    javaStatus.installed
      ? `Java tespit edildi: ${javaStatus.rawVersion} (major: ${javaStatus.major ?? '?'})`
      : 'Java bulunamadı — yalnızca NATIVE sürümler (1.8-26.1) kullanılabilir.'
  );
  if (javaStatus.warning) {
    logger.warn('viaproxy', javaStatus.warning);
  }
  if (!viaProxy.isJarPresent()) {
    logger.warn('viaproxy', `ViaProxy.jar eksik (${viaProxy.getJarPath()}). "npm run viaproxy:download" ile indirebilirsiniz.`);
  }

  const botManager = new BotManager({
    viaProxy,
    dataDir: config.dataDir,
    staggerMinMs: config.swarmStaggerMinMs,
    staggerMaxMs: config.swarmStaggerMaxMs,
    maxFallbackAttempts: config.maxFallbackAttempts,
  });

  const notificationConfig = db.getNotificationConfig({
    discordEnabled: Boolean(config.discordWebhookUrl),
    discordWebhookUrl: config.discordWebhookUrl,
    telegramEnabled: Boolean(config.telegramBotToken && config.telegramChatId),
    telegramBotToken: config.telegramBotToken,
    telegramChatId: config.telegramChatId,
    events: { join: true, kick: true, death: true, lowHealth: true, error: true },
    rateLimitMs: 10000,
  });
  const notifier = new NotificationService(notificationConfig);
  const rulesEngine = new RulesEngine(botManager, notifier);

  // Load persisted profiles & rules
  botManager.loadProfiles(db.listBotProfiles());
  rulesEngine.loadRules(db.listRules());

  // Wire bot events into RulesEngine & NotificationService
  botManager.on('bot_event', (eventName: 'join' | 'death' | 'low_health' | 'private_message' | 'kick' | 'error', payload: Record<string, unknown>) => {
    rulesEngine.handleBotEvent(eventName, payload);
    const botName = String(payload.botName ?? 'Bot');
    switch (eventName) {
      case 'join':
        void notifier.notify('join', `${botName} bağlandı`, `Sürüm: ${String(payload.version ?? '?')} (${String(payload.mode ?? '?')})`);
        break;
      case 'kick':
        void notifier.notify('kick', `${botName} atıldı`, String(payload.reason ?? 'Bilinmeyen sebep'));
        break;
      case 'death':
        void notifier.notify('death', `${botName} öldü`, 'Otomatik yeniden doğma denendi.');
        break;
      case 'low_health':
        void notifier.notify('lowHealth', `${botName} düşük can`, `Mevcut can: ${String(payload.health ?? '?')}`);
        break;
      case 'error':
        void notifier.notify('error', `${botName} hata`, String(payload.message ?? 'Hata oluştu'));
        break;
      default:
        break;
    }
  });

  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024,
  });

  // The origin check guards the API only. The HUD's own pages are public, and rejecting a
  // foreign Origin there turned plain page requests into 500s.
  await app.register(cors, () => (req: FastifyRequest, done: (err: Error | null, options: FastifyCorsOptions) => void) => {
    if (!req.url.startsWith('/api/')) return done(null, { origin: false });
    done(null, {
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (isLocalOrigin(origin) || config.allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        cb(new Error('CORS reddedildi'), false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Panel-Token'],
    });
  });

  app.addHook('onRequest', createAuthGuard(config.panelToken));

  const wsHub = new WsHub(app.server, botManager, viaProxy, config.panelToken);

  await registerApiRoutes(app, {
    config,
    db,
    botManager,
    viaProxy,
    rulesEngine,
    notifier,
    wsHub,
  });

  // Serve built HUD static files when available
  const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDistDir)) {
    await app.register(fastifyStatic, {
      root: clientDistDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/ws')) {
        return reply.code(404).send({ error: 'Endpoint bulunamadı' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.get('/', async () => ({
      message: 'HypeMC Ultimate API çalışıyor. HUD için "npm run build" veya "npm run dev" çalıştırın.',
    }));
  }

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('system', `${signal} sinyali alındı — temiz kapanış başlatılıyor...`);
    rulesEngine.dispose();
    await botManager.shutdownAll();
    await viaProxy.shutdownAll();
    wsHub.close();
    await app.close();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  logger.info(
    'system',
    `HypeMC Ultimate başlatıldı: http://${config.host}:${config.port}${config.panelToken ? ' [API Token Aktif]' : ' [Yerel Loopback]'}`
  );
  console.log(`\n  ⚡ HypeMC Ultimate HUD -> http://${config.host}:${config.port}\n`);
}

bootstrap().catch((err) => {
  console.error('[FATAL] Sunucu başlatılamadı:', err);
  process.exit(1);
});
