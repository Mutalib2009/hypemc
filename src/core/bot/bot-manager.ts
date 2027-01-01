import { EventEmitter } from 'node:events';
import type { BotProfile, BotRuntimeSnapshot } from '../../shared/types.js';
import { logger } from '../logger.js';
import type { ViaProxyManager } from '../viaproxy/manager.js';
import { BotInstance } from './bot-instance.js';

export interface BotManagerOptions {
  viaProxy: ViaProxyManager;
  dataDir: string;
  staggerMinMs: number;
  staggerMaxMs: number;
  maxFallbackAttempts: number;
}

export class BotManager extends EventEmitter {
  private readonly instances = new Map<string, BotInstance>();
  private readonly startQueue: string[] = [];
  private processingQueue = false;
  private readonly options: BotManagerOptions;

  constructor(options: BotManagerOptions) {
    super();
    this.options = options;
  }

  public loadProfiles(profiles: BotProfile[]): void {
    for (const p of profiles) {
      this.registerProfile(p);
    }
  }

  public registerProfile(profile: BotProfile): BotInstance {
    const existing = this.instances.get(profile.id);
    if (existing) {
      existing.updateProfile(profile);
      return existing;
    }

    const inst = new BotInstance(profile, {
      viaProxy: this.options.viaProxy,
      dataDir: this.options.dataDir,
      maxFallbackAttempts: this.options.maxFallbackAttempts,
    });

    inst.on('update', (snap: BotRuntimeSnapshot) => {
      this.emit('bot_update', snap);
    });

    inst.on('event', (eventName: string, payload: Record<string, unknown>) => {
      this.emit('bot_event', eventName, payload);
    });

    this.instances.set(profile.id, inst);
    this.emit('bot_update', inst.getSnapshot());
    return inst;
  }

  public removeBot(id: string): boolean {
    const inst = this.instances.get(id);
    if (!inst) return false;
    const qIdx = this.startQueue.indexOf(id);
    if (qIdx >= 0) this.startQueue.splice(qIdx, 1);
    inst.dispose();
    inst.removeAllListeners();
    this.instances.delete(id);
    this.emit('bot_removed', id);
    return true;
  }

  public getBot(id: string): BotInstance | undefined {
    return this.instances.get(id);
  }

  public getAllSnapshots(): BotRuntimeSnapshot[] {
    return [...this.instances.values()].map((i) => i.getSnapshot());
  }

  public getQueuedStartsCount(): number {
    return this.startQueue.length;
  }

  public async startBot(id: string): Promise<void> {
    const inst = this.instances.get(id);
    if (!inst) throw new Error(`Bot bulunamadı: ${id}`);
    await inst.start();
  }

  public stopBot(id: string, reason?: string): void {
    const inst = this.instances.get(id);
    if (!inst) throw new Error(`Bot bulunamadı: ${id}`);
    const qIdx = this.startQueue.indexOf(id);
    if (qIdx >= 0) this.startQueue.splice(qIdx, 1);
    inst.stop(reason);
  }

  public async reconnectBot(id: string): Promise<void> {
    const inst = this.instances.get(id);
    if (!inst) throw new Error(`Bot bulunamadı: ${id}`);
    await inst.reconnectNow();
  }

  /**
   * Swarm staggered start queue to prevent tripping server connection rate limits.
   */
  public enqueueStaggeredStarts(botIds: string[]): number {
    let added = 0;
    for (const id of botIds) {
      if (!this.instances.has(id)) continue;
      if (this.startQueue.includes(id)) continue;
      this.startQueue.push(id);
      added++;
    }
    if (added > 0) {
      logger.info(
        'system',
        `Swarm kuyruğuna ${added} bot eklendi (gecikme: ${this.options.staggerMinMs}-${this.options.staggerMaxMs}ms + jitter).`
      );
      void this.drainStartQueue();
    }
    return added;
  }

  private async drainStartQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    try {
      while (this.startQueue.length > 0) {
        const nextId = this.startQueue.shift();
        if (!nextId) continue;
        const inst = this.instances.get(nextId);
        if (!inst) continue;

        // Fire-and-forget isolated start so one slow server does not stall the whole queue
        void inst.start().catch((err: unknown) => {
          logger.error(
            'error',
            `Kuyruk başlatma hatası (${inst.profile.name}): ${err instanceof Error ? err.message : String(err)}`
          );
        });

        if (this.startQueue.length > 0) {
          const min = Math.min(this.options.staggerMinMs, this.options.staggerMaxMs);
          const max = Math.max(this.options.staggerMinMs, this.options.staggerMaxMs);
          const jitter = Math.floor(Math.random() * Math.max(200, (max - min) * 0.25));
          const delay = min + Math.floor(Math.random() * (max - min + 1)) + jitter;
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    } finally {
      this.processingQueue = false;
    }
  }

  public resolveTargets(opts: { group?: string; botIds?: string[] }): BotInstance[] {
    if (opts.botIds && opts.botIds.length > 0) {
      return opts.botIds.map((id) => this.instances.get(id)).filter((b): b is BotInstance => Boolean(b));
    }
    if (opts.group && opts.group !== 'ALL') {
      return [...this.instances.values()].filter((b) => b.profile.group === opts.group);
    }
    return [...this.instances.values()];
  }

  public executeSwarmAction(params: {
    action: 'start' | 'stop' | 'reconnect' | 'chat' | 'goto' | 'follow' | 'stop_move';
    group?: string;
    botIds?: string[];
    message?: string;
    x?: number;
    y?: number;
    z?: number;
    targetPlayer?: string;
  }): { affected: number } {
    const targets = this.resolveTargets(params);
    if (params.action === 'start') {
      const affected = this.enqueueStaggeredStarts(targets.map((t) => t.id));
      return { affected };
    }
    for (const bot of targets) {
      try {
        switch (params.action) {
          case 'stop':
            this.stopBot(bot.id, 'Toplu durdurma');
            break;
          case 'reconnect':
            void bot.reconnectNow();
            break;
          case 'chat':
            if (params.message) bot.sendChat(params.message);
            break;
          case 'goto':
            if (typeof params.x === 'number' && typeof params.y === 'number' && typeof params.z === 'number') {
              bot.getNavigation()?.goTo(params.x, params.y, params.z);
            }
            break;
          case 'follow':
            if (params.targetPlayer) {
              bot.getNavigation()?.followPlayer(params.targetPlayer);
            }
            break;
          case 'stop_move':
            bot.getNavigation()?.stop();
            break;
        }
      } catch (err) {
        logger.error(
          'error',
          `Swarm aksiyon hatası (${bot.profile.name}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    return { affected: targets.length };
  }

  /**
   * Emergency Kill Switch — clears start queue and immediately disconnects every bot.
   */
  public killSwitch(): number {
    this.startQueue.length = 0;
    const count = this.instances.size;
    for (const inst of this.instances.values()) {
      inst.stop('ACİL DURDURMA (Kill Switch)');
    }
    logger.warn('system', `ACİL DURDURMA (Kill Switch) tetiklendi — ${count} bot kapatıldı.`);
    return count;
  }

  public getMetrics(): { activeBots: number; totalBots: number; avgPingMs: number; queuedStarts: number } {
    const all = [...this.instances.values()].map((i) => i.getSnapshot());
    const active = all.filter((b) => b.state === 'ACTIVE');
    const pingSum = active.reduce((acc, b) => acc + (b.pingMs > 0 ? b.pingMs : 0), 0);
    const pingCount = active.filter((b) => b.pingMs > 0).length;
    return {
      activeBots: active.length,
      totalBots: all.length,
      avgPingMs: pingCount > 0 ? Math.round(pingSum / pingCount) : 0,
      queuedStarts: this.startQueue.length,
    };
  }

  public async shutdownAll(): Promise<void> {
    this.startQueue.length = 0;
    for (const inst of this.instances.values()) {
      inst.dispose();
    }
    logger.info('system', 'Tüm bot oturumları temiz şekilde sonlandırıldı.');
  }
}
