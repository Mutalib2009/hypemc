import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  automationRuleSchema,
  chatSendSchema,
  createBotSchema,
  inventoryActionSchema,
  navigationCommandSchema,
  notificationUpdateSchema,
  pingRequestSchema,
  swarmActionSchema,
  updateBotSchema,
} from '../shared/schemas.js';
import type { AutomationRule, BotProfile, LogSource } from '../shared/types.js';
import type { NotificationService } from '../core/automation/notifier.js';
import type { RulesEngine } from '../core/automation/rules-engine.js';
import type { BotManager } from '../core/bot/bot-manager.js';
import { runDoctorReport } from '../core/doctor.js';
import { logger } from '../core/logger.js';
import type { AppDatabase } from '../core/storage/database.js';
import { getProtocolRegistry, pingAndInspectServer } from '../core/version-engine/index.js';
import { downloadLatestViaProxy } from '../core/viaproxy/downloader.js';
import type { ViaProxyManager } from '../core/viaproxy/manager.js';
import type { ServerConfig } from './config.js';
import {
  clearAuthCookie,
  constantTimeEqual,
  isRequestAuthorized,
  sanitizeIdentifier,
  setAuthCookie,
} from './security.js';
import type { WsHub } from './ws-hub.js';

export interface RoutesDeps {
  config: ServerConfig;
  db: AppDatabase;
  botManager: BotManager;
  viaProxy: ViaProxyManager;
  rulesEngine: RulesEngine;
  notifier: NotificationService;
  wsHub: WsHub;
}

export async function registerApiRoutes(app: FastifyInstance, deps: RoutesDeps): Promise<void> {
  const { config, db, botManager, viaProxy, rulesEngine, notifier, wsHub } = deps;

  app.get('/api/health', async (req) => ({
    ok: true,
    name: 'HypeMC Ultimate',
    version: '2.0.0',
    uptimeSec: Math.floor(process.uptime()),
    authRequired: Boolean(config.panelToken),
    authenticated: isRequestAuthorized(req, config.panelToken),
  }));

  app.get('/api/auth/status', async (req) => ({
    authRequired: Boolean(config.panelToken),
    authenticated: isRequestAuthorized(req, config.panelToken),
  }));

  // Simple brute-force guard for token login attempts (per client IP).
  const authFailures = new Map<string, { count: number; lockedUntil: number }>();
  const MAX_AUTH_FAILURES = 10;
  const AUTH_LOCK_MS = 60_000;

  app.post('/api/auth/verify', async (req, reply) => {
    if (!config.panelToken) {
      return { ok: true, authRequired: false, authenticated: true };
    }
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const failState = authFailures.get(ip);
    if (failState && failState.lockedUntil > now) {
      const waitSec = Math.ceil((failState.lockedUntil - now) / 1000);
      return reply.code(429).send({
        ok: false,
        authRequired: true,
        authenticated: false,
        error: `Çok fazla hatalı token denemesi. ${waitSec} saniye sonra tekrar deneyin.`,
      });
    }

    const body = req.body as { token?: unknown } | undefined;
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!token || !constantTimeEqual(token, config.panelToken)) {
      const nextCount = (failState && failState.lockedUntil <= now ? failState.count : 0) + 1;
      const locked = nextCount >= MAX_AUTH_FAILURES;
      if (authFailures.size > 1000) authFailures.clear();
      authFailures.set(ip, {
        count: locked ? 0 : nextCount,
        lockedUntil: locked ? now + AUTH_LOCK_MS : 0,
      });
      clearAuthCookie(reply);
      return reply.code(401).send({
        ok: false,
        authRequired: true,
        authenticated: false,
        error: 'Geçersiz giriş bilgisi. Lütfen tekrar deneyin.',
      });
    }
    authFailures.delete(ip);
    setAuthCookie(reply, token);
    return { ok: true, authRequired: true, authenticated: true };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    clearAuthCookie(reply);
    return { ok: true, authRequired: Boolean(config.panelToken), authenticated: !config.panelToken };
  });

  app.get('/api/state', async () => {
    const vp = await viaProxy.getStatus();
    return {
      bots: botManager.getAllSnapshots(),
      viaProxy: vp,
      metrics: wsHub.collectMetrics(),
      recentLogs: logger.getRecent(300),
      registrySummary: getProtocolRegistry().getSummary(),
    };
  });

  // --- Protocol Registry & Server Ping ---
  app.get('/api/versions', async () => {
    const registry = getProtocolRegistry();
    return {
      summary: registry.getSummary(),
      defaultViaProxyClientVersion: registry.getDefaultViaProxyClientVersion(),
      recommendedStableNativeVersions: registry.getRecommendedStableNativeVersions(),
      entries: registry.getAllEntries(),
    };
  });

  app.post('/api/server/ping', async (req, reply) => {
    const parsed = pingRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz ping isteği', details: parsed.error.flatten() });
    }
    try {
      const result = await pingAndInspectServer(parsed.data.host, parsed.data.port, parsed.data.timeoutMs);
      db.cacheServerPing(result);
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Sunucu pinglenemedi',
      });
    }
  });

  app.get('/api/server/cache', async () => ({
    servers: db.getCachedServerPings(25),
  }));

  // --- ViaProxy Management ---
  app.get('/api/viaproxy/status', async () => viaProxy.getStatus());

  app.post('/api/viaproxy/download', async (_req, reply) => {
    try {
      logger.info('viaproxy', 'ViaProxy.jar indirme işlemi başlatıldı (GitHub Releases)...');
      const result = await downloadLatestViaProxy(config.viaProxyJarPath);
      logger.info(
        'viaproxy',
        `ViaProxy indirildi: ${result.assetName} (${result.version}) — ${(result.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
      );
      wsHub.sendNotification('success', 'ViaProxy Hazır', `${result.assetName} (${result.version}) indirildi.`);
      viaProxy.emitStatus();
      return { ok: true, result, status: await viaProxy.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('viaproxy', `ViaProxy indirme hatası: ${msg}`);
      return reply.code(502).send({ error: msg });
    }
  });

  app.post('/api/viaproxy/instances/stop', async (req, reply) => {
    const body = req.body as { key?: string } | undefined;
    if (!body?.key || typeof body.key !== 'string') {
      return reply.code(400).send({ error: 'Köprü anahtarı (key) gerekli' });
    }
    await viaProxy.stopInstance(body.key);
    return { ok: true, status: await viaProxy.getStatus() };
  });

  // --- Doctor Health Report ---
  app.get('/api/doctor', async () =>
    runDoctorReport({
      host: config.host,
      panelTokenEnabled: Boolean(config.panelToken),
      javaPath: config.viaProxyJavaPath,
      jarPath: config.viaProxyJarPath,
      dbPath: config.dbPath,
    })
  );

  // --- Bots CRUD ---
  app.get('/api/bots', async () => ({
    bots: botManager.getAllSnapshots(),
  }));

  app.get('/api/bots/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    return bot.getSnapshot();
  });

  app.post('/api/bots', async (req, reply) => {
    const parsed = createBotSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz bot yapılandırması', details: parsed.error.flatten() });
    }
    const now = Date.now();
    const id = `bot_${crypto.randomBytes(6).toString('hex')}`;
    const data = parsed.data;
    const profile: BotProfile = {
      id,
      name: data.name ?? data.username,
      username: data.username,
      host: data.host,
      port: data.port,
      versionPreference: data.versionPreference,
      authMode: data.authMode,
      group: data.group,
      autoReconnect: data.autoReconnect,
      reconnectBaseMs: data.reconnectBaseMs,
      reconnectMaxMs: data.reconnectMaxMs,
      maxReconnectAttempts: data.maxReconnectAttempts,
      resourcePackPolicy: data.resourcePackPolicy,
      chatSigning: data.chatSigning,
      proxy: data.proxy,
      modules: data.modules,
      createdAt: now,
      updatedAt: now,
    };

    db.upsertBotProfile(profile);
    const inst = botManager.registerProfile(profile);
    logger.info('system', `Yeni bot profili eklendi: ${profile.name} (${profile.host}:${profile.port})`, {
      id: profile.id,
      name: profile.name,
    });
    return reply.code(201).send(inst.getSnapshot());
  });

  app.patch('/api/bots/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const existing = db.getBotProfile(id);
    if (!existing) return reply.code(404).send({ error: 'Bot bulunamadı' });

    const parsed = updateBotSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz güncelleme verisi', details: parsed.error.flatten() });
    }
    const patch = parsed.data;
    let nextProxy = existing.proxy;
    if (patch.proxy) {
      const { password, ...proxyRest } = patch.proxy;
      nextProxy = { ...existing.proxy, ...proxyRest };
      // Snapshots mask the stored password as ***; never overwrite the real secret with the mask.
      if (password !== undefined && password !== '***') {
        nextProxy.password = password;
      }
    }
    const updated: BotProfile = {
      ...existing,
      ...patch,
      proxy: nextProxy,
      modules: patch.modules
        ? {
            antiAfk: { ...existing.modules.antiAfk, ...(patch.modules.antiAfk ?? {}) },
            chat: { ...existing.modules.chat, ...(patch.modules.chat ?? {}) },
            navigation: { ...existing.modules.navigation, ...(patch.modules.navigation ?? {}) },
            survival: { ...existing.modules.survival, ...(patch.modules.survival ?? {}) },
            defense: { ...existing.modules.defense, ...(patch.modules.defense ?? {}) },
            startupMacros: patch.modules.startupMacros ?? existing.modules.startupMacros,
          }
        : existing.modules,
      updatedAt: Date.now(),
    };
    db.upsertBotProfile(updated);
    const inst = botManager.registerProfile(updated);
    return inst.getSnapshot();
  });

  app.delete('/api/bots/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const removed = botManager.removeBot(id);
    db.deleteBotProfile(id);
    if (!removed) return reply.code(404).send({ error: 'Bot bulunamadı' });
    return { ok: true, id };
  });

  // --- Bot Lifecycle ---
  app.post('/api/bots/:id/start', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    void botManager.startBot(id);
    return { ok: true, state: bot.state };
  });

  app.post('/api/bots/:id/stop', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    botManager.stopBot(id);
    return { ok: true, state: bot.state };
  });

  app.post('/api/bots/:id/reconnect', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    void botManager.reconnectBot(id);
    return { ok: true, state: bot.state };
  });

  // --- Bot Control ---
  app.post('/api/bots/:id/chat', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const parsed = chatSendSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Geçersiz mesaj' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    const sent = bot.sendChat(parsed.data.message);
    if (!sent) return reply.code(409).send({ error: 'Bot aktif değil' });
    return { ok: true };
  });

  app.post('/api/bots/:id/navigation', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const parsed = navigationCommandSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz navigasyon komutu', details: parsed.error.flatten() });
    }
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    const nav = bot.getNavigation();
    if (!nav) return reply.code(409).send({ error: 'Bot aktif değil' });

    const cmd = parsed.data;
    let started = true;
    switch (cmd.mode) {
      case 'goto':
        started = nav.goTo(cmd.x, cmd.y, cmd.z);
        break;
      case 'follow':
        started = nav.followPlayer(cmd.player, cmd.range);
        break;
      case 'orbit':
        started = nav.orbitPlayer(cmd.player, cmd.radius);
        break;
      case 'home':
        started = nav.goHome();
        break;
      case 'set_home': {
        const home = bot.setHomeToCurrent();
        if (!home) return reply.code(409).send({ error: 'Bot aktif değil veya konum bilgisi alınamadı.' });
        db.upsertBotProfile(bot.profile);
        return { ok: true, home };
      }
      case 'stop':
        nav.stop();
        break;
      case 'collect':
        void nav.collectBlock(cmd.blockName, cmd.count);
        break;
      case 'deposit':
        void nav.depositToNearestChest(cmd.radius);
        break;
    }
    if (!started) {
      return reply.code(409).send({ error: nav.getLastError() ?? 'Navigasyon komutu başlatılamadı.' });
    }
    return { ok: true };
  });

  app.post('/api/bots/:id/inventory', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz bot ID' });
    const parsed = inventoryActionSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Geçersiz envanter aksiyonu' });
    const bot = botManager.getBot(id);
    if (!bot) return reply.code(404).send({ error: 'Bot bulunamadı' });
    try {
      await bot.performInventoryAction(parsed.data);
      return { ok: true };
    } catch (err) {
      return reply.code(409).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- Swarm & Kill Switch ---
  app.post('/api/swarm', async (req, reply) => {
    const parsed = swarmActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz swarm komutu', details: parsed.error.flatten() });
    }
    const result = botManager.executeSwarmAction(parsed.data);
    return { ok: true, ...result };
  });

  app.post('/api/kill-switch', async () => {
    const stopped = botManager.killSwitch();
    wsHub.sendNotification('error', 'Acil Durdurma Aktif', `${stopped} bot anında durduruldu.`);
    return { ok: true, stopped };
  });

  // --- Logs ---
  app.get('/api/logs', async (req) => {
    const q = req.query as { source?: string; botId?: string; limit?: string; persisted?: string };
    const limit = Math.min(1000, Math.max(10, Number(q.limit ?? 300) || 300));
    if (q.persisted === '1' || q.persisted === 'true') {
      return { logs: db.getPersistedEvents(limit, q.botId || undefined) };
    }
    const allowed: LogSource[] = ['chat', 'system', 'protocol', 'viaproxy', 'error'];
    const source = allowed.includes(q.source as LogSource) ? (q.source as LogSource) : undefined;
    return { logs: logger.getRecent(limit, source, q.botId || undefined) };
  });

  // --- Rules & Automation ---
  app.get('/api/rules', async () => ({
    rules: db.listRules(),
  }));

  app.post('/api/rules', async (req, reply) => {
    const parsed = automationRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz otomasyon kuralı', details: parsed.error.flatten() });
    }
    const rule: AutomationRule = {
      id: parsed.data.id ?? `rule_${crypto.randomBytes(5).toString('hex')}`,
      name: parsed.data.name,
      enabled: parsed.data.enabled,
      trigger: parsed.data.trigger,
      condition: parsed.data.condition,
      actions: parsed.data.actions,
      cooldownMs: parsed.data.cooldownMs,
      lastTriggeredAt: null,
      createdAt: Date.now(),
    };
    db.upsertRule(rule);
    rulesEngine.loadRules(db.listRules());
    return reply.code(201).send(rule);
  });

  app.delete('/api/rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!sanitizeIdentifier(id)) return reply.code(400).send({ error: 'Geçersiz kural ID' });
    const ok = db.deleteRule(id);
    if (!ok) return reply.code(404).send({ error: 'Kural bulunamadı' });
    rulesEngine.loadRules(db.listRules());
    return { ok: true };
  });

  // --- Notifications Settings ---
  app.get('/api/settings/notifications', async () => notifier.getPublicSettings());

  app.put('/api/settings/notifications', async (req, reply) => {
    const parsed = notificationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Geçersiz bildirim ayarları' });
    }
    const current = notifier.getRawConfig();
    const next = {
      ...current,
      discordEnabled: parsed.data.discordEnabled ?? current.discordEnabled,
      discordWebhookUrl:
        parsed.data.discordWebhookUrl !== undefined ? parsed.data.discordWebhookUrl.trim() : current.discordWebhookUrl,
      telegramEnabled: parsed.data.telegramEnabled ?? current.telegramEnabled,
      telegramBotToken:
        parsed.data.telegramBotToken !== undefined ? parsed.data.telegramBotToken.trim() : current.telegramBotToken,
      telegramChatId: parsed.data.telegramChatId !== undefined ? parsed.data.telegramChatId.trim() : current.telegramChatId,
      events: parsed.data.events ?? current.events,
      rateLimitMs: parsed.data.rateLimitMs ?? current.rateLimitMs,
    };
    notifier.updateConfig(next);
    db.saveNotificationConfig(next);
    return notifier.getPublicSettings();
  });

  app.post('/api/settings/notifications/test', async () => {
    await notifier.notify('custom', 'HypeMC Ultimate Test', 'Bildirim entegrasyonu başarıyla çalışıyor.');
    return { ok: true };
  });
}
