import type { Bot } from 'mineflayer';
import { Vec3 } from 'vec3';
import type { NavigationConfig } from '../../../shared/types.js';
import type { LoadedPlugins } from '../plugins.js';

export class NavigationModule {
  private orbitTimer: NodeJS.Timeout | null = null;
  private unstuckTimer: NodeJS.Timeout | null = null;
  private lastPos: { x: number; y: number; z: number } | null = null;
  private stuckTicks = 0;
  private activeTask: string | null = null;
  private lastErrorMessage: string | null = null;
  private disposed = false;
  private config: NavigationConfig;

  constructor(
    private readonly bot: Bot,
    private readonly plugins: LoadedPlugins,
    config: NavigationConfig,
    private readonly onInfo: (msg: string) => void,
    private readonly onError: (msg: string) => void
  ) {
    this.config = config;
    this.configureMovements();
    this.startUnstuckWatchdog();
  }

  public getTask(): string | null {
    return this.activeTask;
  }

  public getLastError(): string | null {
    return this.lastErrorMessage;
  }

  private fail(msg: string): false {
    this.lastErrorMessage = msg;
    this.onError(msg);
    return false;
  }

  public updateConfig(config: NavigationConfig): void {
    this.config = config;
    this.configureMovements();
  }

  private getPathfinderApi() {
    const pf = (this.bot as unknown as { pathfinder?: { setMovements: (m: unknown) => void; setGoal: (g: unknown, dynamic?: boolean) => void; stop: () => void; isMoving: () => boolean } }).pathfinder;
    return pf;
  }

  private configureMovements(): void {
    const pfApi = this.getPathfinderApi();
    if (!pfApi || !this.plugins.pathfinder) return;
    try {
      const mov = new this.plugins.pathfinder.Movements(this.bot);
      mov.canDig = false;
      mov.allow1by1towers = false;
      mov.maxDropDown = this.config.avoidFall ? 3 : 6;
      if (this.config.avoidLava) {
        const blocksToAvoid = mov.blocksToAvoid as Set<number> | undefined;
        const registry = (this.bot as unknown as { registry?: { blocksByName?: Record<string, { id: number }> } }).registry;
        const lavaId = registry?.blocksByName?.lava?.id;
        const fireId = registry?.blocksByName?.fire?.id;
        if (blocksToAvoid && typeof lavaId === 'number') blocksToAvoid.add(lavaId);
        if (blocksToAvoid && typeof fireId === 'number') blocksToAvoid.add(fireId);
      }
      pfApi.setMovements(mov);
    } catch {
      // ignore on degraded plugin environments
    }
  }

  private startUnstuckWatchdog(): void {
    this.unstuckTimer = setInterval(() => {
      if (this.disposed || !this.config.unstuckEnabled || !this.activeTask || !this.bot.entity) {
        this.stuckTicks = 0;
        return;
      }
      const pfApi = this.getPathfinderApi();
      if (!pfApi || !pfApi.isMoving()) {
        this.stuckTicks = 0;
        return;
      }
      const p = this.bot.entity.position;
      if (this.lastPos) {
        const dist = Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z);
        if (dist < 0.15) {
          this.stuckTicks++;
          if (this.stuckTicks >= 4) {
            this.stuckTicks = 0;
            this.bot.setControlState('jump', true);
            setTimeout(() => {
              if (!this.disposed) this.bot.setControlState('jump', false);
            }, 300);
            this.onInfo('Sıkışma kurtarma (unstuck) tetiklendi.');
          }
        } else {
          this.stuckTicks = 0;
        }
      }
      this.lastPos = { x: p.x, y: p.y, z: p.z };
    }, 1500);
  }

  private clearOrbit(): void {
    if (this.orbitTimer) {
      clearInterval(this.orbitTimer);
      this.orbitTimer = null;
    }
  }

  public stop(): void {
    this.clearOrbit();
    this.activeTask = null;
    try {
      this.getPathfinderApi()?.stop();
      this.bot.clearControlStates();
    } catch {
      // ignore
    }
  }

  public goTo(x: number, y: number, z: number, range = 1): boolean {
    this.lastErrorMessage = null;
    if (!this.config.enabled) {
      return this.fail('Navigasyon modülü devre dışı.');
    }
    this.clearOrbit();
    const pfApi = this.getPathfinderApi();
    if (!pfApi || !this.plugins.pathfinder) {
      return this.fail('Navigasyon kullanılamıyor: pathfinder eklentisi bu sürümde devre dışı.');
    }
    this.configureMovements();
    this.activeTask = `Gidiyor: ${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)}`;
    pfApi.setGoal(new this.plugins.pathfinder.goals.GoalNear(x, y, z, range));
    this.onInfo(`Hedefe yönlendirildi: (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
    return true;
  }

  public followPlayer(playerName: string, range = 2.5): boolean {
    this.lastErrorMessage = null;
    if (!this.config.enabled) {
      return this.fail('Navigasyon modülü devre dışı.');
    }
    this.clearOrbit();
    const pfApi = this.getPathfinderApi();
    if (!pfApi || !this.plugins.pathfinder) {
      return this.fail('Takip kullanılamıyor: pathfinder eklentisi bu sürümde devre dışı.');
    }
    const target = this.bot.players[playerName]?.entity;
    if (!target) {
      return this.fail(`Oyuncu görüş alanında değil: ${playerName}`);
    }
    this.configureMovements();
    this.activeTask = `Takip: ${playerName}`;
    pfApi.setGoal(new this.plugins.pathfinder.goals.GoalFollow(target, range), true);
    this.onInfo(`Oyuncu takip ediliyor: ${playerName}`);
    return true;
  }

  public orbitPlayer(playerName: string, radius = 4): boolean {
    this.lastErrorMessage = null;
    if (!this.config.enabled) {
      return this.fail('Navigasyon modülü devre dışı.');
    }
    const pfApi = this.getPathfinderApi();
    if (!pfApi || !this.plugins.pathfinder) {
      return this.fail('Orbit kullanılamıyor: pathfinder eklentisi devre dışı.');
    }
    if (!this.bot.players[playerName]) {
      return this.fail(`Oyuncu görüş alanında değil: ${playerName}`);
    }
    this.stop();
    let angle = 0;
    this.activeTask = `Orbit: ${playerName}`;
    this.onInfo(`Orbit başlatıldı: ${playerName} (r=${radius})`);
    this.orbitTimer = setInterval(() => {
      if (this.disposed) return;
      const target = this.bot.players[playerName]?.entity;
      if (!target) return;
      angle += Math.PI / 4;
      const tx = target.position.x + Math.cos(angle) * radius;
      const tz = target.position.z + Math.sin(angle) * radius;
      const ty = target.position.y;
      pfApi.setGoal(new this.plugins.pathfinder!.goals.GoalNear(tx, ty, tz, 1));
    }, 900);
    return true;
  }

  public goHome(): boolean {
    this.lastErrorMessage = null;
    if (!this.config.home) {
      return this.fail('Ev (home) konumu tanımlı değil.');
    }
    return this.goTo(this.config.home.x, this.config.home.y, this.config.home.z, 1);
  }

  public async collectBlock(blockName: string, count = 16): Promise<void> {
    if (!this.config.enabled) {
      this.onError('Navigasyon modülü devre dışı.');
      return;
    }
    if (!this.plugins.collectBlockAvailable) {
      this.onError('Blok toplama kullanılamıyor: collectblock eklentisi devre dışı.');
      return;
    }
    const collector = (this.bot as unknown as { collectBlock?: { collect: (targets: unknown[]) => Promise<void> } }).collectBlock;
    const registry = (this.bot as unknown as { registry?: { blocksByName?: Record<string, { id: number }> } }).registry;
    const blockInfo = registry?.blocksByName?.[blockName];
    if (!collector || !blockInfo) {
      this.onError(`Bilinmeyen blok veya eklenti hatası: ${blockName}`);
      return;
    }
    try {
      const positions = this.bot.findBlocks({ matching: blockInfo.id, maxDistance: 32, count });
      if (positions.length === 0) {
        this.onError(`Yakında "${blockName}" bloğu bulunamadı.`);
        return;
      }
      const blocks = positions.map((p) => this.bot.blockAt(p)).filter(Boolean);
      this.activeTask = `Topluyor: ${blockName} (${blocks.length})`;
      this.onInfo(`${blocks.length} adet ${blockName} toplanıyor...`);
      await collector.collect(blocks);
      this.onInfo(`Blok toplama tamamlandı: ${blockName}`);
    } catch (err) {
      this.onError(`Blok toplama hatası: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.activeTask = null;
    }
  }

  public async depositToNearestChest(radius = 8): Promise<void> {
    if (!this.config.enabled) {
      this.onError('Navigasyon modülü devre dışı.');
      return;
    }
    try {
      const registry = (this.bot as unknown as { registry?: { blocksByName?: Record<string, { id: number }> } }).registry;
      const chestId = registry?.blocksByName?.chest?.id;
      const barrelId = registry?.blocksByName?.barrel?.id;
      const ids = [chestId, barrelId].filter((id): id is number => typeof id === 'number');
      if (ids.length === 0) {
        this.onError('Sandık blok ID bilgisi alınamadı.');
        return;
      }
      const pos = this.bot.findBlock({ matching: ids, maxDistance: radius });
      if (!pos) {
        this.onError(`${radius} blok içinde sandık/varil bulunamadı.`);
        return;
      }
      const chestBlock = this.bot.blockAt(pos.position);
      if (!chestBlock) return;
      this.activeTask = 'Sandığa aktarıyor';
      const chest = await this.bot.openContainer(chestBlock);
      try {
        let moved = 0;
        for (const item of [...this.bot.inventory.items()]) {
          try {
            await chest.deposit(item.type, item.metadata, item.count);
            moved += item.count;
          } catch {
            break;
          }
        }
        this.onInfo(`Sandığa ${moved} eşya aktarıldı.`);
      } finally {
        try {
          chest.close();
        } catch {
          // ignore if server already closed the window
        }
      }
    } catch (err) {
      this.onError(`Sandık aktarım hatası: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.activeTask = null;
    }
  }

  public getCurrentPosition(): { x: number; y: number; z: number } | null {
    const p = this.bot.entity?.position;
    if (!p) return null;
    return { x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), z: Number(p.z.toFixed(2)) };
  }

  public getVec3Home(): Vec3 | null {
    if (!this.config.home) return null;
    return new Vec3(this.config.home.x, this.config.home.y, this.config.home.z);
  }

  public dispose(): void {
    this.disposed = true;
    this.clearOrbit();
    if (this.unstuckTimer) {
      clearInterval(this.unstuckTimer);
      this.unstuckTimer = null;
    }
  }
}
