import type { Bot } from 'mineflayer';
import type { SurvivalConfig } from '../../../shared/types.js';
import type { LoadedPlugins } from '../plugins.js';

export class SurvivalModule {
  private tickTimer: NodeJS.Timeout | null = null;
  private fishing = false;
  private armorEquipBusy = false;
  private nextFishAttemptAt = 0;
  private disposed = false;
  private config: SurvivalConfig;

  constructor(
    private readonly bot: Bot,
    private readonly plugins: LoadedPlugins,
    config: SurvivalConfig,
    private readonly onInfo: (msg: string) => void,
    private readonly onError: (msg: string) => void,
    private readonly onSafetyDisconnect: (reason: string) => void
  ) {
    this.config = config;
    this.configureAutoEat();
    this.startLoop();
  }

  public isFishing(): boolean {
    return this.fishing;
  }

  public updateConfig(config: SurvivalConfig): void {
    this.config = config;
    this.configureAutoEat();
  }

  private configureAutoEat(): void {
    if (!this.plugins.autoEatAvailable) return;
    try {
      const ae = (this.bot as unknown as {
        autoEat?: {
          options?: Record<string, unknown>;
          setOpts?: (opts: Record<string, unknown>) => void;
          enableAuto?: () => void;
          disableAuto?: () => void;
        };
      }).autoEat;
      if (!ae) return;
      const opts = {
        priority: 'foodPoints',
        minHunger: this.config.autoEatFoodThreshold,
        minHealth: this.config.autoEatHealthThreshold,
        bannedFood: ['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish'],
      };
      if (typeof ae.setOpts === 'function') {
        ae.setOpts(opts);
      } else if (ae.options) {
        Object.assign(ae.options, opts);
      }
      if (this.config.autoEatEnabled) {
        ae.enableAuto?.();
      } else {
        ae.disableAuto?.();
      }
    } catch {
      // gracefully ignore plugin version differences
    }
  }

  private startLoop(): void {
    this.tickTimer = setInterval(() => {
      if (this.disposed || !this.bot.entity) return;
      try {
        // 1. Auto armor equip
        if (this.config.autoArmorEnabled && this.plugins.armorManagerAvailable && !this.armorEquipBusy) {
          const am = (this.bot as unknown as { armorManager?: { equipAll?: () => Promise<void> | void } }).armorManager;
          const result = am?.equipAll?.();
          if (result && typeof (result as Promise<void>).then === 'function') {
            this.armorEquipBusy = true;
            void (result as Promise<void>)
              .catch(() => undefined)
              .finally(() => {
                this.armorEquipBusy = false;
              });
          }
        }

        // 2. Low-health safety disconnect
        if (
          this.config.autoDisconnectEnabled &&
          this.bot.health > 0 &&
          this.bot.health <= this.config.autoDisconnectHealthThreshold
        ) {
          this.onSafetyDisconnect(
            `Düşük can koruması tetiklendi (can: ${this.bot.health.toFixed(1)} <= ${this.config.autoDisconnectHealthThreshold})`
          );
          return;
        }

        // 3. Threat player detection
        if (this.config.autoDisconnectOnThreatPlayer || this.config.autoFleeEnabled) {
          const wl = new Set(this.config.threatPlayerWhitelist.map((n) => n.toLowerCase()));
          const selfName = this.bot.username.toLowerCase();
          for (const [name, info] of Object.entries(this.bot.players)) {
            if (!info.entity) continue;
            if (name.toLowerCase() === selfName || wl.has(name.toLowerCase())) continue;
            const dist = info.entity.position.distanceTo(this.bot.entity.position);
            if (dist <= 18) {
              if (this.config.autoDisconnectOnThreatPlayer) {
                this.onSafetyDisconnect(`Whitelist dışı oyuncu algılandı: ${name} (${dist.toFixed(1)}m)`);
                return;
              }
              if (this.config.autoFleeEnabled) {
                const away = this.bot.entity.position.minus(info.entity.position).normalize();
                const yaw = Math.atan2(-away.x, -away.z);
                void this.bot.look(yaw, 0, true);
                this.bot.setControlState('sprint', true);
                this.bot.setControlState('forward', true);
                setTimeout(() => {
                  if (!this.disposed) {
                    this.bot.setControlState('forward', false);
                    this.bot.setControlState('sprint', false);
                  }
                }, 900);
              }
            }
          }
        }

        // 4. Auto fish loop
        if (this.config.autoFishEnabled && !this.fishing && Date.now() >= this.nextFishAttemptAt) {
          void this.runFishCycle();
        }
      } catch (err) {
        this.onError(`Hayatta kalma modülü hatası: ${err instanceof Error ? err.message : String(err)}`);
      }
    }, 1500);
  }

  private async runFishCycle(): Promise<void> {
    if (this.disposed || this.fishing || !this.config.autoFishEnabled) return;
    const rod = this.bot.inventory.items().find((i) => i.name === 'fishing_rod');
    if (!rod) return;

    this.fishing = true;
    try {
      await this.bot.equip(rod, 'hand');
      this.onInfo('Otomatik balıkçılık başlatıldı.');
      await this.bot.fish();
    } catch (err) {
      // Wait before retrying so a failed cast (e.g. no water nearby) does not spam logs.
      this.nextFishAttemptAt = Date.now() + 15000;
      if (this.config.autoFishEnabled && !this.disposed) {
        this.onError(`Balıkçılık durdu: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      this.fishing = false;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.fishing = false;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}
