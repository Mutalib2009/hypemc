import type { BotFSMState } from '../../shared/types.js';

/**
 * Explicit allowed transitions for the Bot Finite State Machine.
 * Any transition not listed here is strictly rejected at runtime.
 */
export const ALLOWED_FSM_TRANSITIONS: Readonly<Record<BotFSMState, readonly BotFSMState[]>> = {
  DISCONNECTED: ['RESOLVING', 'STOPPED', 'ERROR', 'RECONNECTING'],
  RESOLVING: ['PINGING', 'BRIDGING', 'CONNECTING', 'RECONNECTING', 'STOPPED', 'ERROR'],
  PINGING: ['BRIDGING', 'CONNECTING', 'RECONNECTING', 'STOPPED', 'ERROR'],
  BRIDGING: ['CONNECTING', 'RECONNECTING', 'STOPPED', 'ERROR'],
  CONNECTING: ['LOGGING_IN', 'BRIDGING', 'RESOLVING', 'RECONNECTING', 'STOPPED', 'ERROR'],
  LOGGING_IN: ['SPAWNING', 'ACTIVE', 'RECONNECTING', 'STOPPED', 'ERROR'],
  SPAWNING: ['ACTIVE', 'RECONNECTING', 'STOPPED', 'ERROR'],
  ACTIVE: ['RECONNECTING', 'DISCONNECTED', 'STOPPED', 'ERROR'],
  RECONNECTING: ['RESOLVING', 'DISCONNECTED', 'STOPPED', 'ERROR'],
  STOPPED: ['RESOLVING', 'DISCONNECTED'],
  ERROR: ['RESOLVING', 'RECONNECTING', 'DISCONNECTED', 'STOPPED'],
};

export class InvalidStateTransitionError extends Error {
  public readonly from: BotFSMState;
  public readonly to: BotFSMState;

  constructor(from: BotFSMState, to: BotFSMState, reason?: string) {
    super(`Geçersiz FSM durum geçişi: ${from} -> ${to}${reason ? ` (${reason})` : ''}`);
    this.name = 'InvalidStateTransitionError';
    this.from = from;
    this.to = to;
  }
}

export class BotFSM {
  private current: BotFSMState;
  private readonly history: Array<{ from: BotFSMState; to: BotFSMState; at: number; reason?: string }> = [];
  private readonly onChange?: (from: BotFSMState, to: BotFSMState, reason?: string) => void;

  constructor(
    initial: BotFSMState = 'DISCONNECTED',
    onChange?: (from: BotFSMState, to: BotFSMState, reason?: string) => void
  ) {
    this.current = initial;
    this.onChange = onChange;
  }

  public get state(): BotFSMState {
    return this.current;
  }

  public canTransitionTo(next: BotFSMState): boolean {
    if (next === this.current) return true;
    return ALLOWED_FSM_TRANSITIONS[this.current].includes(next);
  }

  public transition(next: BotFSMState, reason?: string): void {
    if (next === this.current) return;
    if (!this.canTransitionTo(next)) {
      throw new InvalidStateTransitionError(this.current, next, reason);
    }
    const prev = this.current;
    this.current = next;
    this.history.push({ from: prev, to: next, at: Date.now(), reason });
    if (this.history.length > 50) {
      this.history.shift();
    }
    this.onChange?.(prev, next, reason);
  }

  public forceReset(next: BotFSMState = 'DISCONNECTED', reason = 'forceReset'): void {
    const prev = this.current;
    this.current = next;
    this.history.push({ from: prev, to: next, at: Date.now(), reason });
    if (this.history.length > 50) {
      this.history.shift();
    }
    if (prev !== next) {
      this.onChange?.(prev, next, reason);
    }
  }

  public getHistory() {
    return [...this.history];
  }

  public isRunning(): boolean {
    return (
      this.current === 'RESOLVING' ||
      this.current === 'PINGING' ||
      this.current === 'BRIDGING' ||
      this.current === 'CONNECTING' ||
      this.current === 'LOGGING_IN' ||
      this.current === 'SPAWNING' ||
      this.current === 'ACTIVE' ||
      this.current === 'RECONNECTING'
    );
  }
}
