import type { Bot } from 'mineflayer';
import type { AntiAfkConfig } from '../../../shared/types.js';

type ControlKey = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'sneak' | 'sprint';
type MoveDirection = 'forward' | 'back' | 'left' | 'right';

const BAD_FLOOR_BLOCKS = new Set([
  'air',
  'cave_air',
  'void_air',
  'lava',
  'flowing_lava',
  'magma_block',
  'fire',
  'soul_fire',
  'cactus',
]);

const BAD_STEP_BLOCKS = new Set(['lava', 'flowing_lava', 'fire', 'soul_fire']);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AntiAfkModule {
  private timer: NodeJS.Timeout | null = null;
  private disposed = false;
  private config: AntiAfkConfig;
  private readonly activeControls = new Set<ControlKey>();
  private lastPos: { x: number; y: number; z: number } | null = null;
  private stagnantChecks = 0;
  private hadFirstCheck = false;

  constructor(
    private readonly bot: Bot,
    config: AntiAfkConfig,
    private readonly onError: (msg: string) => void
  ) {
    this.config = config;
    this.scheduleNext(true);
  }

  public updateConfig(config: AntiAfkConfig): void {
    this.config = config;
    if (!config.enabled) {
      this.clearTimer();
      this.releaseControls();
    } else if (!this.timer && !this.disposed) {
      this.scheduleNext(true);
    }
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(initial = false): void {
    this.clearTimer();
    if (this.disposed || !this.config.enabled) return;
    const min = Math.min(this.config.intervalMinMs, this.config.intervalMaxMs);
    const max = Math.max(this.config.intervalMinMs, this.config.intervalMaxMs);
    // Act soon after spawn so short server AFK timeouts do not kick the bot before the first action.
    const delay = initial
      ? Math.min(2500, Math.max(600, Math.floor(min / 3)))
      : min + Math.floor(Math.random() * (max - min + 1));
    this.timer = setTimeout(() => {
      void this.performAction().finally(() => {
        if (!this.disposed && this.config.enabled) {
          this.scheduleNext();
        }
      });
    }, delay);
  }

  private press(key: ControlKey): void {
    this.activeControls.add(key);
    this.bot.setControlState(key, true);
  }

  private release(key: ControlKey): void {
    this.activeControls.delete(key);
    try {
      this.bot.setControlState(key, false);
    } catch {
      // ignore when bot is already gone
    }
  }

  private releaseControls(): void {
    for (const key of [...this.activeControls]) {
      this.release(key);
    }
  }

  private isPathfinding(): boolean {
    const pf = (this.bot as unknown as { pathfinder?: { isMoving?: () => boolean } }).pathfinder;
    try {
      return Boolean(pf?.isMoving?.());
    } catch {
      return false;
    }
  }

  /**
   * Returns true when the bot has not changed position since the previous check.
   * Stagnant bots get a movement action first, because servers kick idle players.
   */
  private checkStagnation(): boolean {
    const pos = this.bot.entity?.position;
    if (!pos) return false;
    // Treat the first check as stagnant so the bot makes a real movement move soon after spawn.
    if (!this.hadFirstCheck) {
      this.hadFirstCheck = true;
      this.lastPos = { x: pos.x, y: pos.y, z: pos.z };
      return true;
    }
    if (
      this.lastPos &&
      Math.hypot(pos.x - this.lastPos.x, pos.y - this.lastPos.y, pos.z - this.lastPos.z) < 0.08
    ) {
      this.stagnantChecks++;
    } else {
      this.stagnantChecks = 0;
    }
    this.lastPos = { x: pos.x, y: pos.y, z: pos.z };
    return this.stagnantChecks > 0;
  }

  private isSafeStep(dx: number, dz: number): boolean {
    try {
      const pos = this.bot.entity?.position;
      if (!pos) return false;
      const targetPos = pos.offset(dx, 0, dz);
      const below = this.bot.blockAt(targetPos.offset(0, -1, 0));
      const feet = this.bot.blockAt(targetPos);
      const head = this.bot.blockAt(targetPos.offset(0, 1, 0));
      if (!below || !feet || !head) return false;
      if (BAD_FLOOR_BLOCKS.has(below.name)) return false;
      if (BAD_STEP_BLOCKS.has(feet.name) || BAD_STEP_BLOCKS.has(head.name)) return false;
      const solid = feet.boundingBox === 'block' || head.boundingBox === 'block';
      return !solid;
    } catch {
      return false;
    }
  }

  private stepVector(dir: MoveDirection): { dx: number; dz: number } {
    const yaw = this.bot.entity?.yaw ?? 0;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    switch (dir) {
      case 'forward':
        return { dx: -sin, dz: -cos };
      case 'back':
        return { dx: sin, dz: cos };
      case 'right':
        return { dx: cos, dz: -sin };
      case 'left':
        return { dx: -cos, dz: sin };
    }
  }

  private async jumpBriefly(durationMs: number): Promise<void> {
    if (!this.bot.entity?.onGround || this.disposed || !this.config.enabled) return;
    this.press('jump');
    await sleep(durationMs);
    if (!this.disposed) {
      this.release('jump');
    }
  }

  private async walkStep(): Promise<void> {
    if (!this.bot.entity) return;
    const dirs: MoveDirection[] = ['forward', 'back', 'left', 'right'];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j]!, dirs[i]!];
    }

    for (const dir of dirs) {
      const { dx, dz } = this.stepVector(dir);
      if (!this.isSafeStep(dx, dz)) continue;

      if (this.config.sprint) this.press('sprint');
      this.press(dir);
      await sleep(450 + Math.floor(Math.random() * 400));
      if (this.disposed || !this.config.enabled) {
        this.releaseControls();
        return;
      }
      // Hop while walking so small rises and obstacles do not stop the movement.
      if (this.config.jump && Math.random() < 0.4) {
        await this.jumpBriefly(180);
      }
      if (!this.disposed && this.config.enabled) {
        this.release(dir);
        if (this.config.sprint) this.release('sprint');
      }
      return;
    }

    // Boxed in: at least jump in place so the server sees movement input.
    if (this.config.jump) {
      await this.jumpBriefly(220);
    }
  }

  private async smallStep(): Promise<void> {
    const dirs: MoveDirection[] = ['forward', 'back', 'left', 'right'];
    dirs.sort(() => Math.random() - 0.5);
    for (const dir of dirs) {
      const { dx, dz } = this.stepVector(dir);
      if (!this.isSafeStep(dx, dz)) continue;
      if (this.disposed || !this.config.enabled) return;
      this.press(dir);
      await sleep(260);
      if (!this.disposed) this.release(dir);
      return;
    }
  }

  private async performAction(): Promise<void> {
    if (this.disposed || !this.config.enabled || !this.bot.entity) return;
    try {
      const stagnant = this.checkStagnation();
      const canControl = !this.isPathfinding();

      const movementActions: Array<() => Promise<void>> = [];
      if (canControl && this.config.walk) {
        movementActions.push(() => this.walkStep());
      }
      if (canControl && this.config.smallStep) {
        movementActions.push(() => this.smallStep());
      }
      if (canControl && this.config.jump) {
        movementActions.push(() => this.jumpBriefly(220));
      }
      if (canControl && this.config.sneak) {
        movementActions.push(async () => {
          this.press('sneak');
          await sleep(450);
          if (!this.disposed) this.release('sneak');
        });
      }

      const perceptionActions: Array<() => Promise<void>> = [];
      if (this.config.lookAround) {
        perceptionActions.push(async () => {
          const yaw = this.bot.entity!.yaw + (Math.random() - 0.5) * 1.1;
          const pitch = Math.max(-0.9, Math.min(0.9, (Math.random() - 0.5) * 0.6));
          await this.bot.look(yaw, pitch, true);
        });
      }
      if (this.config.swingArm) {
        perceptionActions.push(async () => {
          this.bot.swingArm('right');
        });
      }

      // If the bot has not moved since the last check, force a movement action first.
      const pool = stagnant && movementActions.length > 0 ? movementActions : [...movementActions, ...perceptionActions];
      if (pool.length === 0) return;
      const picked = pool[Math.floor(Math.random() * pool.length)]!;
      await picked();
    } catch (err) {
      this.releaseControls();
      this.onError(`Anti-AFK hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.releaseControls();
  }
}
