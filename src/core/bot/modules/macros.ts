import type { StartupMacroStep } from '../../../shared/types.js';

export class StartupMacrosRunner {
  private timers: NodeJS.Timeout[] = [];
  private disposed = false;

  public run(steps: StartupMacroStep[], send: (cmd: string) => void): void {
    this.dispose();
    this.disposed = false;
    let cumulative = 0;
    for (const step of steps) {
      const cmd = step.command.trim();
      if (!cmd) continue;
      cumulative += Math.max(0, step.delayMs);
      const timer = setTimeout(() => {
        if (!this.disposed) {
          send(cmd);
        }
      }, cumulative);
      this.timers.push(timer);
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const t of this.timers) {
      clearTimeout(t);
    }
    this.timers = [];
  }
}
