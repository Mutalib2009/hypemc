import type { Bot } from 'mineflayer';
import type { DefenseConfig } from '../../../shared/types.js';

const HOSTILE_MOB_NAMES = new Set([
  'zombie',
  'zombie_villager',
  'husk',
  'drowned',
  'frostbite',
  'skeleton',
  'stray',
  'bogged',
  'creeper',
  'spider',
  'cave_spider',
  'witch',
  'pillager',
  'vindicator',
  'evoker',
  'phantom',
  'enderman',
  'blaze',
  'wither_skeleton',
  'slime',
  'magma_cube',
  'silverfish',
  'endermite',
  'hoglin',
  'piglin_brute',
]);

export class DefenseModule {
  private timer: NodeJS.Timeout | null = null;
  private lastAttackAt = 0;
  private disposed = false;
  private config: DefenseConfig;

  constructor(
    private readonly bot: Bot,
    config: DefenseConfig,
    private readonly onError: (msg: string) => void
  ) {
    this.config = config;
    this.start();
  }

  public updateConfig(config: DefenseConfig): void {
    this.config = config;
  }

  private start(): void {
    this.timer = setInterval(() => {
      if (this.disposed || !this.config.enabled || !this.config.targetHostileMobs || !this.bot.entity) return;
      const now = Date.now();
      if (now - this.lastAttackAt < this.config.attackCooldownMs) return;

      try {
        let nearest: { entity: NonNullable<Bot['entities'][string]>; dist: number } | null = null;
        for (const entity of Object.values(this.bot.entities)) {
          if (!entity || entity.id === this.bot.entity.id) continue;
          const entityName = (entity.name ?? '').toLowerCase();
          if (entity.type !== 'mob' && entity.type !== 'hostile') continue;
          if (!HOSTILE_MOB_NAMES.has(entityName)) continue;

          const dist = entity.position.distanceTo(this.bot.entity.position);
          if (dist <= this.config.maxDistance && (!nearest || dist < nearest.dist)) {
            nearest = { entity, dist };
          }
        }

        if (nearest) {
          void this.bot.lookAt(nearest.entity.position.offset(0, nearest.entity.height * 0.7, 0), true);
          this.bot.attack(nearest.entity);
          this.lastAttackAt = now;
        }
      } catch (err) {
        this.onError(`Savunma modülü hatası: ${err instanceof Error ? err.message : String(err)}`);
      }
    }, 250);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
