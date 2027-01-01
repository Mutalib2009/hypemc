import { describe, expect, it } from 'vitest';
import { BotFSM, InvalidStateTransitionError } from '../src/core/bot/fsm.js';

describe('BotFSM', () => {
  it('follows the valid lifecycle path through ACTIVE', () => {
    const fsm = new BotFSM();
    expect(fsm.state).toBe('DISCONNECTED');
    fsm.transition('RESOLVING');
    fsm.transition('PINGING');
    fsm.transition('BRIDGING');
    fsm.transition('CONNECTING');
    fsm.transition('LOGGING_IN');
    fsm.transition('SPAWNING');
    fsm.transition('ACTIVE');
    expect(fsm.state).toBe('ACTIVE');
    expect(fsm.isRunning()).toBe(true);
  });

  it('strictly rejects invalid state transitions', () => {
    const fsm = new BotFSM('DISCONNECTED');
    expect(() => fsm.transition('ACTIVE')).toThrow(InvalidStateTransitionError);
    expect(() => fsm.transition('SPAWNING')).toThrow(InvalidStateTransitionError);
    expect(() => fsm.transition('LOGGING_IN')).toThrow(InvalidStateTransitionError);
    expect(fsm.state).toBe('DISCONNECTED');

    fsm.transition('STOPPED');
    expect(() => fsm.transition('CONNECTING')).toThrow(InvalidStateTransitionError);
    expect(fsm.isRunning()).toBe(false);
  });

  it('tracks transition history and allows idempotent same-state transition', () => {
    const fsm = new BotFSM('DISCONNECTED');
    fsm.transition('DISCONNECTED');
    expect(fsm.getHistory().length).toBe(0);
    fsm.transition('RESOLVING', 'start');
    fsm.transition('CONNECTING', 'native');
    expect(fsm.getHistory().map((h) => h.to)).toEqual(['RESOLVING', 'CONNECTING']);
  });
});
