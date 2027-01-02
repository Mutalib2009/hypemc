import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import type { Bot, BotOptions } from 'mineflayer';
import type {
  BotProfile,
  BotRuntimeSnapshot,
  ConnectionMode,
  InventoryItemSnapshot,
  MicrosoftDeviceCode,
  PluginStatus,
  RadarEntitySnapshot,
} from '../../shared/types.js';
import { componentToPlainText, parseMinecraftText, segmentsToLegacyText } from '../../shared/minecraft-text.js';
import { redactSensitiveText } from '../../shared/redact.js';
import { logger } from '../logger.js';
import {
  getProtocolRegistry,
  isProtocolMismatchError,
  resolveConnectionPlan,
  type VersionDecision,
} from '../version-engine/index.js';
import type { ViaProxyManager } from '../viaproxy/manager.js';
import { getAuthCacheDir, toDeviceCodeSnapshot, type MsaCallbackData } from './auth.js';
import { BotFSM } from './fsm.js';
import { loadBotPluginsSafely, type LoadedPlugins } from './plugins.js';
import { createProxyConnectFn } from './proxy-connector.js';
import { calculateReconnectDelayMs, classifyKickReason, shouldAutoReconnect, type KickClassification } from './reconnect.js';
import { AntiAfkModule } from './modules/anti-afk.js';
import { ChatCenterModule } from './modules/chat-center.js';
import { NavigationModule } from './modules/navigation.js';
import { SurvivalModule } from './modules/survival.js';
import { DefenseModule } from './modules/defense.js';
import { StartupMacrosRunner } from './modules/macros.js';

const require = createRequire(import.meta.url);
const mineflayer = require('mineflayer') as { createBot: (opts: BotOptions) => Bot };

export interface BotInstanceEvents {
  update: [snapshot: BotRuntimeSnapshot];
  event: [eventName: 'join' | 'death' | 'low_health' | 'private_message' | 'kick' | 'error', payload: Record<string, unknown>];
}

export interface BotInstanceDeps {
  viaProxy: ViaProxyManager;
  dataDir: string;
  maxFallbackAttempts: number;
}

const HOSTILE_TYPES = new Set([
  'zombie', 'zombie_villager', 'husk', 'drowned', 'frostbite', 'skeleton', 'stray', 'bogged',
  'creeper', 'spider', 'cave_spider', 'witch', 'pillager', 'vindicator', 'evoker', 'phantom',
  'enderman', 'blaze', 'wither_skeleton', 'slime', 'magma_cube', 'hoglin', 'piglin_brute',
]);

export class BotInstance extends EventEmitter {
  public profile: BotProfile;
  private readonly fsm: BotFSM;
  private readonly deps: BotInstanceDeps;

  private bot: Bot | null = null;
  private plugins: LoadedPlugins | null = null;
  private antiAfk: AntiAfkModule | null = null;
  private chatCenter: ChatCenterModule | null = null;
  private navigation: NavigationModule | null = null;
  private survival: SurvivalModule | null = null;
  private defense: DefenseModule | null = null;
  private macros = new StartupMacrosRunner();

  private activeViaProxyKey: string | null = null;
  private viaProxyPort: number | null = null;
  private detectedVersion: string | null = null;
  private activeVersion: string | null = null;
  private activeProtocol: number | null = null;
  private connectionMode: ConnectionMode | null = null;
  private pluginStatus: PluginStatus[] = [];

  private lastError: string | null = null;
  private lastKickReason: string | null = null;
  private kickClassification: KickClassification | null = null;
  private reconnectAttempt = 0;
  private fallbackAttempt = 0;
  private fallbackChain: string[] = [];
  private connectedAt: number | null = null;
  private deviceCode: MicrosoftDeviceCode | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private respawnTimer: NodeJS.Timeout | null = null;
  private manualStop = false;
  private lowHealthAlerted = false;
  private attemptCounter = 0;
  private updateTimer: NodeJS.Timeout | null = null;

  constructor(profile: BotProfile, deps: BotInstanceDeps) {
    super();
    this.profile = profile;
    this.deps = deps;
    this.fsm = new BotFSM('DISCONNECTED', (from, to, reason) => {
      logger.debug('system', `FSM: ${from} -> ${to}${reason ? ` (${reason})` : ''}`, this.logRef());
      this.scheduleUpdateEmit();
    });
  }

  private logRef() {
    return { id: this.profile.id, name: this.profile.name };
  }

  public get state() {
    return this.fsm.state;
  }

  public get id() {
    return this.profile.id;
  }

  public updateProfile(profile: BotProfile): void {
    this.profile = profile;
    this.antiAfk?.updateConfig(profile.modules.antiAfk);
    this.chatCenter?.updateConfig(profile.modules.chat);
    this.navigation?.updateConfig(profile.modules.navigation);
    this.survival?.updateConfig(profile.modules.survival);
    this.defense?.updateConfig(profile.modules.defense);
    this.scheduleUpdateEmit();
  }

  public async start(): Promise<void> {
    if (this.fsm.isRunning() && this.fsm.state !== 'RECONNECTING') {
      return;
    }
    this.clearReconnectTimer();
    this.manualStop = false;
    this.lastError = null;
    this.lastKickReason = null;
    this.kickClassification = null;
    this.reconnectAttempt = 0;
    this.fallbackAttempt = 0;
    this.fallbackChain = [];
    this.lowHealthAlerted = false;
    await this.connectCycle();
  }

  public async reconnectNow(): Promise<void> {
    this.clearReconnectTimer();
    this.manualStop = false;
    this.cleanupActiveClient('manuel yeniden bağlanma');
    this.reconnectAttempt = 0;
    this.fallbackAttempt = 0;
    this.fsm.forceReset('DISCONNECTED', 'reconnectNow');
    await this.connectCycle();
  }

  public stop(reason = 'Kullanıcı tarafından durduruldu'): void {
    this.manualStop = true;
    this.clearReconnectTimer();
    this.cleanupActiveClient(reason);
    if (this.fsm.canTransitionTo('STOPPED')) {
      this.fsm.transition('STOPPED', reason);
    } else {
      this.fsm.forceReset('STOPPED', reason);
    }
    logger.info('system', `Bot durduruldu: ${reason}`, this.logRef());
    this.emitUpdateNow();
  }

  public dispose(): void {
    this.manualStop = true;
    this.clearReconnectTimer();
    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
      this.updateTimer = null;
    }
    this.cleanupActiveClient('dispose');
    this.fsm.forceReset('STOPPED', 'dispose');
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private cleanupActiveClient(reason: string): void {
    if (this.respawnTimer) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
    this.macros.dispose();
    this.antiAfk?.dispose();
    this.antiAfk = null;
    this.chatCenter?.dispose();
    this.chatCenter = null;
    this.navigation?.dispose();
    this.navigation = null;
    this.survival?.dispose();
    this.survival = null;
    this.defense?.dispose();
    this.defense = null;

    const currentBot = this.bot;
    this.bot = null;
    if (currentBot) {
      try {
        currentBot.removeAllListeners();
        // A socket error arriving after cleanup must not become an unhandled 'error' that kills the process.
        currentBot.on('error', () => {});
        currentBot.quit(reason);
      } catch {
        try {
          currentBot.end(reason);
        } catch {
          // ignore
        }
      }
    }

    if (this.activeViaProxyKey) {
      this.deps.viaProxy.releaseBridge(this.profile.id, this.activeViaProxyKey);
      this.activeViaProxyKey = null;
      this.viaProxyPort = null;
    }

    this.connectedAt = null;
    this.deviceCode = null;
  }

  private async connectCycle(overrideVersion?: string): Promise<void> {
    const cycleId = ++this.attemptCounter;
    const isStale = () => cycleId !== this.attemptCounter || this.manualStop;

    try {
      this.fsm.forceReset('RESOLVING', 'connectCycle');
      const registry = getProtocolRegistry();
      let plan: VersionDecision;

      if (overrideVersion) {
        this.fsm.transition('PINGING', 'fallback resolve');
        plan = await resolveConnectionPlan(
          this.profile.host,
          this.profile.port,
          overrideVersion,
          this.deps.maxFallbackAttempts,
          registry
        );
      } else {
        if (this.profile.versionPreference === 'AUTO') {
          this.fsm.transition('PINGING', 'AUTO SLP tespiti');
        }
        plan = await resolveConnectionPlan(
          this.profile.host,
          this.profile.port,
          this.profile.versionPreference,
          this.deps.maxFallbackAttempts,
          registry
        );
        this.fallbackChain = plan.fallbackChain;
      }

      if (isStale()) return;

      this.detectedVersion = plan.detectedVersion;
      this.activeVersion = plan.selectedVersion;
      this.activeProtocol = plan.selectedProtocol;
      this.connectionMode = plan.mode;

      logger.info(
        'protocol',
        `Sürüm kararı: ${plan.selectedVersion} (proto: ${plan.selectedProtocol ?? '?'}) — Mod: ${plan.mode}${plan.srvUsed ? ' [SRV]' : ''} -> ${plan.targetHost}:${plan.targetPort}`,
        this.logRef()
      );
      for (const w of plan.warnings) {
        logger.warn('protocol', w, this.logRef());
      }

      let connectHost = plan.targetHost;
      let connectPort = plan.targetPort;
      let mineflayerVersion = plan.selectedVersion;

      // Dual-layer hybrid engine: spin up shared ViaProxy bridge when required
      if (plan.mode === 'VIAPROXY') {
        this.fsm.transition('BRIDGING', `ViaProxy ${plan.selectedVersion}`);
        const bridge = await this.deps.viaProxy.acquireBridge({
          botId: this.profile.id,
          targetHost: plan.targetHost,
          targetPort: plan.targetPort,
          targetVersion: plan.selectedVersion,
          authMode: this.profile.authMode,
        });
        if (isStale()) {
          this.deps.viaProxy.releaseBridge(this.profile.id, bridge.key);
          return;
        }
        this.activeViaProxyKey = bridge.key;
        this.viaProxyPort = bridge.localPort;
        connectHost = bridge.localHost;
        connectPort = bridge.localPort;
        mineflayerVersion = bridge.clientVersion;
      } else {
        // Mineflayer expects exact tested/supported version string (26.1 / 26.1.1 / 26.1.2 share protocol 775)
        if (plan.selectedVersion === '26.1' || plan.selectedVersion.startsWith('26.1.')) {
          mineflayerVersion = '26.1';
        }
      }

      this.fsm.transition('CONNECTING', `${connectHost}:${connectPort}`);

      const botOpts: BotOptions = {
        host: connectHost,
        port: connectPort,
        username: this.profile.username,
        auth: this.profile.authMode === 'microsoft' ? 'microsoft' : 'offline',
        version: mineflayerVersion,
        hideErrors: true,
        checkTimeoutInterval: 45_000,
        profilesFolder: getAuthCacheDir(this.deps.dataDir),
        onMsaCode: (data: MsaCallbackData) => {
          this.deviceCode = toDeviceCodeSnapshot(data);
          logger.info(
            'system',
            `Microsoft giriş kodu hazır: ${data.user_code} (${data.verification_uri})`,
            this.logRef()
          );
          this.emitUpdateNow();
        },
      };

      if (!this.profile.chatSigning || plan.mode === 'VIAPROXY') {
        (botOpts as unknown as Record<string, unknown>).disableChatSigning = true;
      }

      // Apply per-bot SOCKS/HTTP proxy only when connecting directly (not looping back to local ViaProxy)
      if (plan.mode === 'NATIVE' && this.profile.proxy.type !== 'none' && this.profile.proxy.host.trim()) {
        const connectFn = createProxyConnectFn(this.profile.proxy, connectHost, connectPort);
        if (connectFn) {
          (botOpts as unknown as Record<string, unknown>).connect = connectFn;
          logger.info(
            'system',
            `Proxy kullanılıyor: ${this.profile.proxy.type.toUpperCase()} ${this.profile.proxy.host}:${this.profile.proxy.port}`,
            this.logRef()
          );
        }
      }

      const bot = mineflayer.createBot(botOpts);
      this.bot = bot;

      // Safe version-gated plugin loading with graceful degradation
      this.plugins = loadBotPluginsSafely(bot, mineflayerVersion);
      this.pluginStatus = this.plugins.status;
      for (const ps of this.pluginStatus) {
        if (ps.degraded) {
          logger.warn('protocol', `Eklenti devre dışı (${ps.name}): ${ps.reason ?? 'uyumsuz'}`, this.logRef());
        }
      }

      this.bindBotEvents(bot, cycleId);
      this.emitUpdateNow();
    } catch (err) {
      if (isStale()) return;
      const msg = redactSensitiveText(err instanceof Error ? err.message : String(err));
      this.lastError = msg;
      logger.error('error', `Bağlantı başlatma hatası: ${msg}`, this.logRef());
      this.emit('event', 'error', { botId: this.profile.id, botName: this.profile.name, message: msg });
      // Missing Java / ViaProxy.jar is a configuration problem; retrying cannot fix it.
      const classification: KickClassification = /java kurulu değil|viaproxy\.jar bulunamadı/i.test(msg)
        ? 'permanent'
        : 'temporary';
      this.handleFailureAndMaybeReconnect(msg, classification, true);
    }
  }

  private bindBotEvents(bot: Bot, cycleId: number): void {
    const isStale = () => cycleId !== this.attemptCounter || this.bot !== bot;

    bot.once('login', () => {
      if (isStale()) return;
      this.deviceCode = null;
      if (this.fsm.canTransitionTo('LOGGING_IN')) {
        this.fsm.transition('LOGGING_IN', 'login packet');
      }
      logger.info('system', `Sunucuya giriş yapıldı (${this.activeVersion} / ${this.connectionMode}).`, this.logRef());
    });

    bot.once('spawn', () => {
      if (isStale()) return;
      this.connectedAt = Date.now();
      this.reconnectAttempt = 0;
      this.fallbackAttempt = 0;
      this.lastError = null;
      this.lastKickReason = null;
      this.kickClassification = null;
      this.lowHealthAlerted = false;

      if (this.fsm.canTransitionTo('SPAWNING')) {
        this.fsm.transition('SPAWNING', 'spawned');
      }
      if (this.fsm.canTransitionTo('ACTIVE')) {
        this.fsm.transition('ACTIVE', 'ready');
      }

      this.initializeModules(bot);
      logger.info('system', `Bot dünyada doğdu ve AKTİF.`, this.logRef());
      this.emit('event', 'join', {
        botId: this.profile.id,
        botName: this.profile.name,
        version: this.activeVersion,
        mode: this.connectionMode,
      });

      // Run delayed startup macro sequence
      if (this.profile.modules.startupMacros.length > 0) {
        this.macros.run(this.profile.modules.startupMacros, (cmd) => {
          this.sendChat(cmd);
        });
      }

      this.emitUpdateNow();
    });

    bot.on('messagestr', (message, position, jsonMsg) => {
      if (isStale()) return;
      const rawSegments = parseMinecraftText(jsonMsg ?? message);
      const legacy = segmentsToLegacyText(rawSegments) || message;
      const plain = componentToPlainText(jsonMsg ?? message) || message;
      if (!plain.trim()) return;

      const isPrivate =
        position === 'chat' &&
        /(\bwhispers?\b|\bwhispered\b|\bfısıldadı\b|\b->\s*you\b|\[\s*\S+\s*->\s*me\s*\]|özel mesaj)/i.test(plain);

      logger.info('chat', plain, this.logRef(), legacy);
      this.chatCenter?.handleIncoming(plain, isPrivate);

      if (isPrivate && this.profile.modules.chat.capturePrivateMessages) {
        this.emit('event', 'private_message', {
          botId: this.profile.id,
          botName: this.profile.name,
          message: plain,
        });
      }
    });

    bot.on('resourcePack', (url) => {
      if (isStale()) return;
      if (this.profile.resourcePackPolicy === 'accept') {
        logger.info('protocol', `Kaynak paketi otomatik kabul edildi: ${url}`, this.logRef());
        try {
          bot.acceptResourcePack();
        } catch {
          // ignore unsupported version call
        }
      } else if (this.profile.resourcePackPolicy === 'reject') {
        logger.info('protocol', `Kaynak paketi reddedildi: ${url}`, this.logRef());
        try {
          bot.denyResourcePack();
        } catch {
          // ignore
        }
      }
    });

    bot.on('health', () => {
      if (isStale()) return;
      if (bot.health <= 6 && bot.health > 0 && !this.lowHealthAlerted) {
        this.lowHealthAlerted = true;
        this.emit('event', 'low_health', {
          botId: this.profile.id,
          botName: this.profile.name,
          health: bot.health,
        });
      } else if (bot.health > 10) {
        this.lowHealthAlerted = false;
      }
      this.scheduleUpdateEmit();
    });

    bot.on('death', () => {
      if (isStale()) return;
      const respawnCfg = this.profile.modules.survival;
      const autoRespawn = respawnCfg.autoRespawnEnabled !== false;
      const delayMs = Math.max(0, Math.min(15000, respawnCfg.autoRespawnDelayMs ?? 1500));
      logger.warn(
        'system',
        autoRespawn
          ? `Bot öldü! ${(delayMs / 1000).toFixed(1)}s sonra yeniden doğacak.`
          : 'Bot öldü! Otomatik yeniden doğma kapalı.',
        this.logRef()
      );
      this.emit('event', 'death', { botId: this.profile.id, botName: this.profile.name });
      if (autoRespawn) {
        if (this.respawnTimer) clearTimeout(this.respawnTimer);
        this.respawnTimer = setTimeout(() => {
          this.respawnTimer = null;
          if (isStale()) return;
          try {
            bot.respawn();
          } catch {
            // ignore if server handles auto-respawn
          }
        }, delayMs);
      }
      this.scheduleUpdateEmit();
    });

    bot.on('move', () => {
      if (isStale()) return;
      this.scheduleUpdateEmit();
    });

    bot.on('kicked', (reasonRaw) => {
      if (isStale()) return;
      const reason = redactSensitiveText(componentToPlainText(reasonRaw) || String(reasonRaw));
      const classification = classifyKickReason(reason);
      this.lastKickReason = reason;
      this.kickClassification = classification;
      logger.warn('error', `Sunucudan atıldı [${classification.toUpperCase()}]: ${reason}`, this.logRef());
      this.emit('event', 'kick', {
        botId: this.profile.id,
        botName: this.profile.name,
        reason,
        classification,
      });
      this.handleFailureAndMaybeReconnect(reason, classification, false);
    });

    bot.on('error', (err) => {
      if (isStale()) return;
      const msg = redactSensitiveText(err?.message || String(err));
      // Isolate PartialReadError & transient protocol errors without crashing backend
      this.lastError = msg;
      logger.error('error', `İstemci hatası: ${msg}`, this.logRef());
      this.emit('event', 'error', { botId: this.profile.id, botName: this.profile.name, message: msg });
      if (isProtocolMismatchError(msg) && /partialreaderror|unsupported protocol|outdated/i.test(msg)) {
        this.handleFailureAndMaybeReconnect(msg, 'protocol', false);
        return;
      }
      // Some connection failures emit only "error" (no "end"); start the reconnect flow here.
      const preActive =
        this.fsm.state === 'RESOLVING' ||
        this.fsm.state === 'PINGING' ||
        this.fsm.state === 'BRIDGING' ||
        this.fsm.state === 'CONNECTING' ||
        this.fsm.state === 'LOGGING_IN' ||
        this.fsm.state === 'SPAWNING';
      if (preActive && /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|connect|socket|network|timeout/i.test(msg)) {
        this.handleFailureAndMaybeReconnect(msg, 'temporary', false);
      }
    });

    bot.on('end', (reason) => {
      if (isStale()) return;
      const msg = redactSensitiveText(String(reason || 'bağlantı kapandı'));
      if (this.manualStop || this.fsm.state === 'RECONNECTING' || this.fsm.state === 'STOPPED') {
        return;
      }
      logger.info('system', `Bağlantı sonlandı: ${msg}`, this.logRef());
      this.handleFailureAndMaybeReconnect(msg, this.kickClassification ?? 'temporary', false);
    });
  }

  private initializeModules(bot: Bot): void {
    const safeErr = (m: string) => logger.warn('error', m, this.logRef());
    const safeInfo = (m: string) => logger.info('system', m, this.logRef());
    const loaded = this.plugins ?? {
      status: [],
      autoEatAvailable: false,
      collectBlockAvailable: false,
      pvpAvailable: false,
      armorManagerAvailable: false,
    };

    this.antiAfk = new AntiAfkModule(bot, this.profile.modules.antiAfk, safeErr);
    this.chatCenter = new ChatCenterModule(
      bot,
      this.profile.modules.chat,
      (out) => logger.info('chat', out, this.logRef()),
      safeErr
    );
    this.navigation = new NavigationModule(bot, loaded, this.profile.modules.navigation, safeInfo, safeErr);
    this.survival = new SurvivalModule(
      bot,
      loaded,
      this.profile.modules.survival,
      safeInfo,
      safeErr,
      (reason) => {
        logger.warn('system', reason, this.logRef());
        this.stop(reason);
      }
    );
    this.defense = new DefenseModule(bot, this.profile.modules.defense, safeErr);
  }

  private handleFailureAndMaybeReconnect(
    reason: string,
    classification: KickClassification,
    immediateFromConnectCatch: boolean
  ): void {
    this.cleanupActiveClient(reason);
    if (this.manualStop) {
      this.fsm.forceReset('STOPPED', 'manualStop');
      this.emitUpdateNow();
      return;
    }

    // Controlled fallback chain for protocol mismatches (max 3 attempts, never infinite loop)
    if (
      (classification === 'protocol' || (immediateFromConnectCatch && isProtocolMismatchError(reason))) &&
      this.profile.versionPreference === 'AUTO' &&
      this.fallbackAttempt + 1 < Math.min(this.deps.maxFallbackAttempts, this.fallbackChain.length)
    ) {
      this.fallbackAttempt++;
      const nextVersion = this.fallbackChain[this.fallbackAttempt];
      if (nextVersion) {
        logger.warn(
          'protocol',
          `Protokol uyumsuzluğu — kontrollü fallback denemesi ${this.fallbackAttempt + 1}/${Math.min(this.deps.maxFallbackAttempts, this.fallbackChain.length)}: ${nextVersion}`,
          this.logRef()
        );
        this.fsm.forceReset('RECONNECTING', `fallback:${nextVersion}`);
        this.reconnectTimer = setTimeout(() => {
          void this.connectCycle(nextVersion);
        }, 1800);
        this.emitUpdateNow();
        return;
      }
    }

    if (classification === 'permanent') {
      this.lastError = reason;
      this.fsm.forceReset('ERROR', 'permanent kick');
      logger.error('error', `Kalıcı ret/ban algılandı — otomatik yeniden bağlanma durduruldu.`, this.logRef());
      this.emitUpdateNow();
      return;
    }

    if (
      !shouldAutoReconnect({
        autoReconnect: this.profile.autoReconnect,
        classification,
        attempt: this.reconnectAttempt,
        maxAttempts: this.profile.maxReconnectAttempts,
      })
    ) {
      this.fsm.forceReset(this.lastError ? 'ERROR' : 'DISCONNECTED', 'no-reconnect');
      this.emitUpdateNow();
      return;
    }

    const delayMs = calculateReconnectDelayMs({
      attempt: this.reconnectAttempt,
      baseMs: this.profile.reconnectBaseMs,
      maxMs: this.profile.reconnectMaxMs,
    });
    this.reconnectAttempt++;
    this.fsm.forceReset('RECONNECTING', `retry #${this.reconnectAttempt}`);
    logger.info(
      'system',
      `Yeniden bağlanma planlandı (#${this.reconnectAttempt}) — ${(delayMs / 1000).toFixed(1)}s sonra.`,
      this.logRef()
    );
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualStop) {
        void this.connectCycle();
      }
    }, delayMs);
    this.emitUpdateNow();
  }

  public sendChat(message: string): boolean {
    if (!this.bot || this.fsm.state !== 'ACTIVE') return false;
    if (this.chatCenter) {
      this.chatCenter.enqueue(message);
    } else {
      this.bot.chat(message);
    }
    return true;
  }

  public getNavigation(): NavigationModule | null {
    return this.navigation;
  }

  public async performInventoryAction(action: {
    action: 'equip' | 'drop' | 'use_hand' | 'swap_hotbar';
    slot?: number;
    destination?: 'hand' | 'off-hand' | 'head' | 'torso' | 'legs' | 'feet';
    all?: boolean;
    hotbarSlot?: number;
  }): Promise<void> {
    if (!this.bot || this.fsm.state !== 'ACTIVE') {
      throw new Error('Bot aktif değil');
    }
    if (action.action === 'use_hand') {
      this.bot.activateItem();
      return;
    }
    if (action.action === 'swap_hotbar' && typeof action.hotbarSlot === 'number') {
      this.bot.setQuickBarSlot(action.hotbarSlot);
      return;
    }
    if (typeof action.slot !== 'number') {
      throw new Error('Slot belirtilmedi');
    }
    const item = this.bot.inventory.slots[action.slot];
    if (!item) {
      throw new Error(`Slot ${action.slot} boş`);
    }
    if (action.action === 'equip') {
      await this.bot.equip(item, action.destination ?? 'hand');
    } else if (action.action === 'drop') {
      await this.bot.toss(item.type, item.metadata, action.all ? item.count : 1);
    }
  }

  public setHomeToCurrent(): { x: number; y: number; z: number; dimension: string } | null {
    const pos = this.bot?.entity?.position;
    if (!pos) return null;
    const home = {
      x: Number(pos.x.toFixed(1)),
      y: Number(pos.y.toFixed(1)),
      z: Number(pos.z.toFixed(1)),
      dimension: String(this.bot?.game?.dimension ?? 'overworld'),
    };
    this.profile.modules.navigation.home = home;
    this.navigation?.updateConfig(this.profile.modules.navigation);
    logger.info('system', `Ev (home) ayarlandı: ${home.x}, ${home.y}, ${home.z}`, this.logRef());
    this.emitUpdateNow();
    return home;
  }

  private buildInventorySnapshot(): InventoryItemSnapshot[] {
    // mineflayer only creates bot.inventory once its plugins are injected, after createBot() returns.
    if (!this.bot?.inventory) return [];
    const out: InventoryItemSnapshot[] = [];
    for (let slot = 0; slot < this.bot.inventory.slots.length; slot++) {
      const item = this.bot.inventory.slots[slot];
      if (!item) continue;
      const enchants = (item.enchants ?? []).map((e: { name?: string; lvl?: number }) => `${e.name ?? 'enchant'} ${e.lvl ?? 1}`);
      out.push({
        slot,
        name: item.name,
        displayName: item.displayName || item.name,
        count: item.count,
        durability: typeof item.maxDurability === 'number' && typeof item.durabilityUsed === 'number'
          ? Math.max(0, item.maxDurability - item.durabilityUsed)
          : undefined,
        maxDurability: typeof item.maxDurability === 'number' ? item.maxDurability : undefined,
        enchants: enchants.length > 0 ? enchants : undefined,
      });
    }
    return out;
  }

  private buildRadarSnapshot(): RadarEntitySnapshot[] {
    if (!this.bot?.entity) return [];
    const selfPos = this.bot.entity.position;
    const out: RadarEntitySnapshot[] = [];
    for (const entity of Object.values(this.bot.entities)) {
      if (!entity || entity.id === this.bot.entity.id) continue;
      const dist = entity.position.distanceTo(selfPos);
      if (dist > 64) continue;
      let kind: RadarEntitySnapshot['kind'] = 'object';
      let name = entity.displayName || entity.name || 'Varlık';
      const entityType = String(entity.type ?? '');
      if (entityType === 'player') {
        kind = 'player';
        name = entity.username || name;
      } else if (entityType === 'hostile' || HOSTILE_TYPES.has((entity.name ?? '').toLowerCase())) {
        kind = 'hostile';
      } else if (entityType === 'animal' || entityType === 'passive' || entityType === 'mob') {
        kind = 'passive';
      } else {
        continue;
      }
      out.push({
        id: entity.id,
        kind,
        name,
        x: Number((entity.position.x - selfPos.x).toFixed(1)),
        y: Number((entity.position.y - selfPos.y).toFixed(1)),
        z: Number((entity.position.z - selfPos.z).toFixed(1)),
        distance: Number(dist.toFixed(1)),
      });
    }
    out.sort((a, b) => a.distance - b.distance);
    return out.slice(0, 60);
  }

  public getSnapshot(): BotRuntimeSnapshot {
    const bot = this.bot;
    const pos = bot?.entity?.position;
    const pingMs =
      bot?.player && typeof bot.player.ping === 'number'
        ? bot.player.ping
        : bot?.players?.[this.profile.username]?.ping ?? 0;

    // Never expose proxy credentials in API/WebSocket snapshots.
    const safeProfile: BotProfile = this.profile.proxy.password
      ? { ...this.profile, proxy: { ...this.profile.proxy, password: '***' } }
      : this.profile;

    return {
      id: this.profile.id,
      profile: safeProfile,
      state: this.fsm.state,
      detectedVersion: this.detectedVersion,
      activeVersion: this.activeVersion,
      activeProtocol: this.activeProtocol,
      connectionMode: this.connectionMode,
      viaProxyPort: this.viaProxyPort,
      health: bot && typeof bot.health === 'number' ? Number(bot.health.toFixed(1)) : 0,
      maxHealth: 20,
      food: bot && typeof bot.food === 'number' ? Math.round(bot.food) : 0,
      saturation: bot && typeof bot.foodSaturation === 'number' ? Number(bot.foodSaturation.toFixed(1)) : 0,
      xpLevel: bot?.experience?.level ?? 0,
      xpProgress: bot?.experience?.progress ?? 0,
      pingMs: Number.isFinite(pingMs) ? Math.max(0, Math.round(pingMs)) : 0,
      dimension: bot?.game?.dimension ? String(bot.game.dimension).replace('minecraft:', '') : '-',
      position: pos ? { x: Number(pos.x.toFixed(1)), y: Number(pos.y.toFixed(1)), z: Number(pos.z.toFixed(1)) } : null,
      yaw: bot?.entity?.yaw ?? 0,
      pitch: bot?.entity?.pitch ?? 0,
      isMoving: Boolean(this.navigation?.getTask()),
      isEating: Boolean((bot as unknown as { autoEat?: { isEating?: boolean } })?.autoEat?.isEating),
      isFishing: Boolean(this.survival?.isFishing()),
      lastError: this.lastError,
      lastKickReason: this.lastKickReason,
      kickClassification: this.kickClassification,
      reconnectAttempt: this.reconnectAttempt,
      fallbackAttempt: this.fallbackAttempt,
      connectedAt: this.connectedAt,
      uptimeSec: this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      pluginStatus: [...this.pluginStatus],
      inventory: this.buildInventorySnapshot(),
      radar: this.buildRadarSnapshot(),
      deviceCode: this.deviceCode,
      activeTask: this.navigation?.getTask() ?? null,
    };
  }

  private scheduleUpdateEmit(): void {
    if (this.updateTimer) return;
    this.updateTimer = setTimeout(() => {
      this.updateTimer = null;
      this.emit('update', this.getSnapshot());
    }, 200);
  }

  public emitUpdateNow(): void {
    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
      this.updateTimer = null;
    }
    this.emit('update', this.getSnapshot());
  }
}
