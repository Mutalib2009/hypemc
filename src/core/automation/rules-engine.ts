import type { AutomationRule, RuleAction } from '../../shared/types.js';
import type { BotManager } from '../bot/bot-manager.js';
import { logger } from '../logger.js';
import type { NotificationService } from './notifier.js';

export class RulesEngine {
  private rules: AutomationRule[] = [];
  private intervalTimers = new Map<string, NodeJS.Timeout>();
  private lastTriggered = new Map<string, number>();

  constructor(
    private readonly botManager: BotManager,
    private readonly notifier: NotificationService,
    private readonly onRuleTriggered?: (rule: AutomationRule) => void
  ) {}

  public loadRules(rules: AutomationRule[]): void {
    this.dispose();
    this.rules = [...rules];
    for (const rule of this.rules) {
      if (rule.enabled && rule.trigger.type === 'interval') {
        this.scheduleInterval(rule);
      }
    }
  }

  public getRules(): AutomationRule[] {
    return [...this.rules];
  }

  private scheduleInterval(rule: AutomationRule): void {
    if (rule.trigger.type !== 'interval') return;
    const ms = Math.max(1000, rule.trigger.intervalMs);
    const timer = setInterval(() => {
      this.runIntervalRule(rule);
    }, ms);
    this.intervalTimers.set(rule.id, timer);
  }

  private runIntervalRule(rule: AutomationRule): void {
    const cond = rule.condition;
    if (!cond || (!cond.botId && !cond.group && typeof cond.healthBelow !== 'number' && !cond.contains)) {
      this.executeRule(rule, {});
      return;
    }
    // Interval triggers carry no message text, so a "contains" filter cannot match.
    if (cond.contains) return;

    let targets;
    if (cond.botId) {
      const bot = this.botManager.getBot(cond.botId);
      targets = bot ? [bot] : [];
    } else if (cond.group) {
      targets = this.botManager.resolveTargets({ group: cond.group });
    } else {
      targets = this.botManager.resolveTargets({});
    }

    for (const bot of targets) {
      const payload: Record<string, unknown> = {
        botId: bot.id,
        botName: bot.profile.name,
        health: bot.getSnapshot().health,
      };
      if (this.matchesCondition(rule, payload)) {
        this.executeRule(rule, payload, `${rule.id}:${bot.id}`);
      }
    }
  }

  public handleBotEvent(
    eventName: 'join' | 'death' | 'low_health' | 'private_message' | 'kick' | 'error',
    payload: Record<string, unknown>
  ): void {
    for (const rule of this.rules) {
      if (!rule.enabled || rule.trigger.type !== 'event') continue;
      if (rule.trigger.event !== eventName) continue;
      if (!this.matchesCondition(rule, payload)) continue;
      this.executeRule(rule, payload);
    }
  }

  private matchesCondition(rule: AutomationRule, payload: Record<string, unknown>): boolean {
    const cond = rule.condition;
    if (!cond) return true;
    const botId = typeof payload.botId === 'string' ? payload.botId : undefined;
    if (cond.botId && cond.botId !== botId) return false;
    if (cond.group && botId) {
      const bot = this.botManager.getBot(botId);
      if (!bot || bot.profile.group !== cond.group) return false;
    }
    if (typeof cond.healthBelow === 'number') {
      const health = typeof payload.health === 'number' ? payload.health : 20;
      if (health >= cond.healthBelow) return false;
    }
    if (cond.contains) {
      const text = `${String(payload.message ?? '')} ${String(payload.reason ?? '')}`.toLowerCase();
      if (!text.includes(cond.contains.toLowerCase())) return false;
    }
    return true;
  }

  private executeRule(rule: AutomationRule, payload: Record<string, unknown>, cooldownKey?: string): void {
    const now = Date.now();
    const key = cooldownKey ?? rule.id;
    const last = this.lastTriggered.get(key) ?? 0;
    if (rule.cooldownMs > 0 && now - last < rule.cooldownMs) {
      return;
    }
    this.lastTriggered.set(key, now);
    rule.lastTriggeredAt = now;
    this.onRuleTriggered?.(rule);

    logger.debug('system', `Kural tetiklendi: ${rule.name}`);
    for (const action of rule.actions) {
      this.runAction(action, payload);
    }
  }

  private runAction(action: RuleAction, payload: Record<string, unknown>): void {
    const contextBotId = typeof payload.botId === 'string' ? payload.botId : undefined;
    const resolveBots = (target: string) => {
      if (target === 'SELF' && contextBotId) {
        const b = this.botManager.getBot(contextBotId);
        return b ? [b] : [];
      }
      if (target === 'ALL') {
        return this.botManager.resolveTargets({});
      }
      if (target.startsWith('GROUP:')) {
        return this.botManager.resolveTargets({ group: target.slice(6) });
      }
      const b = this.botManager.getBot(target);
      return b ? [b] : [];
    };

    switch (action.type) {
      case 'chat':
        for (const bot of resolveBots(action.target)) bot.sendChat(action.message);
        break;
      case 'command':
        for (const bot of resolveBots(action.target)) {
          bot.sendChat(action.command.startsWith('/') ? action.command : `/${action.command}`);
        }
        break;
      case 'notify':
        void this.notifier.notify('custom', action.title, action.message);
        break;
      case 'disconnect':
        for (const bot of resolveBots(action.target)) this.botManager.stopBot(bot.id, 'Kural tetiklendi');
        break;
      case 'reconnect':
        for (const bot of resolveBots(action.target)) void this.botManager.reconnectBot(bot.id);
        break;
    }
  }

  public dispose(): void {
    for (const t of this.intervalTimers.values()) {
      clearInterval(t);
    }
    this.intervalTimers.clear();
  }
}
