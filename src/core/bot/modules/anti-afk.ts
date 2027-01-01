import type { Bot } from 'mineflayer';
import type { AntiAfkConfig } from '../../../shared/types.js';

function isSafeStepBlock(bot: Bot, dx: number, dz: number): boolean {
  try {
    const pos = bot.entity?.position;
    if (!pos) return false;
    const targetPos = pos.offset(dx, 0, dz);
    const below = bot.blockAt(targetPos.offset(0, -1, 0));
    const feet = bot.blockAt(targetPos);
    const head = bot.blockAt(targetPos.offset(0, 1, 0));
    if (!below || !feet || !head) return false;
    const badFloor = ['air', 'cave_air', 'void_air', 'lava', 'flowing_lava', 'magma_block', 'fire', 'soul_fire', 'cactus'];
    if (badFloor.includes(below.name)) return false;
    const solid = feet.boundingBox === 'block' || head.boundingBox === 'block';
    return !solid;
  } catch {
    return false;
  }
}

export class AntiAfkModule {
  private timer: NodeJS.Timeout | null = null;
  private disposed = false;
  private config: AntiAfkConfig;

  constructor(
    private readonly bot: Bot,
    config: AntiAfkConfig,
    private readonly onError: (msg: string) => void
  ) {
    this.config = config;
    this.scheduleNext();
  }

  public updateConfig(config: AntiAfkConfig): void {
    this.config = config;
    if (!config.enabled) {
      this.clearTimer();
    } else if (!this.timer && !this.disposed) {
      this.scheduleNext();
    }
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    this.clearTimer();
    if (this.disposed || !this.config.enabled) return;
    const min = Math.min(this.config.intervalMinMs, this.config.intervalMaxMs);
    const max = Math.max(this.config.intervalMinMs, this.config.intervalMaxMs);
    const delay = min + Math.floor(Math.random() * (max - min + 1));
    this.timer = setTimeout(() => {
      void this.performAction().finally(() => {
        if (!this.disposed && this.config.enabled) {
          this.scheduleNext();
        }
      });
    }, delay);
  }

  private async performAction(): Promise<void> {
    if (this.disposed || !this.config.enabled || !this.bot.entity) return;
    try {
      const actions: Array<() => Promise<void>> = [];

      if (this.config.lookAround) {
        actions.push(async () => {
          const yaw = this.bot.entity.yaw + (Math.random() - 0.5) * 1.1;
          const pitch = Math.max(-0.9, Math.min(0.9, (Math.random() - 0.5) * 0.6));
          await this.bot.look(yaw, pitch, true);
        });
      }
      if (this.config.swingArm) {
        actions.push(async () => {
          this.bot.swingArm('right');
        });
      }
      if (this.config.jump) {
        actions.push(async () => {
          if (this.bot.entity.onGround) {
            this.bot.setControlState('jump', true);
            await new Promise((r) => setTimeout(r, 220));
            if (!this.disposed) this.bot.setControlState('jump', false);
          }
        });
      }
      if (this.config.sneak) {
        actions.push(async () => {
          this.bot.setControlState('sneak', true);
          await new Promise((r) => setTimeout(r, 450));
          if (!this.disposed) this.bot.setControlState('sneak', false);
        });
      }
      if (this.config.smallStep) {
        actions.push(async () => {
          const dir = Math.random() > 0.5 ? 'forward' : 'back';
          const angle = this.bot.entity.yaw;
          const dx = -Math.sin(angle) * (dir === 'forward' ? 1 : -1);
          const dz = -Math.cos(angle) * (dir === 'forward' ? 1 : -1);
          if (isSafeStepBlock(this.bot, dx, dz)) {
            this.bot.setControlState(dir, true);
            await new Promise((r) => setTimeout(r, 260));
            if (!this.disposed) this.bot.setControlState(dir, false);
          }
        });
      }

      if (actions.length === 0) return;
      const picked = actions[Math.floor(Math.random() * actions.length)]!;
      await picked();
    } catch (err) {
      this.onError(`Anti-AFK hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }
}
