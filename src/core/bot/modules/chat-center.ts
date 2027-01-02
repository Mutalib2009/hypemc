import type { Bot } from 'mineflayer';
import type { ChatConfig } from '../../../shared/types.js';
import { isSensitiveCommand } from '../../../shared/redact.js';

export class ChatCenterModule {
  private readonly queue: string[] = [];
  private sending = false;
  private lastSentAt = 0;
  private repeatTimer: NodeJS.Timeout | null = null;
  private repeatIndex = 0;
  private readonly responderCooldowns = new Map<string, number>();
  private disposed = false;
  private config: ChatConfig;

  constructor(
    private readonly bot: Bot,
    config: ChatConfig,
    private readonly onOutboundLog: (message: string) => void,
    private readonly onError: (msg: string) => void
  ) {
    this.config = config;
    this.configureRepeat();
  }

  public updateConfig(config: ChatConfig): void {
    this.config = config;
    if (!config.enabled) {
      this.queue.length = 0;
    }
    this.configureRepeat();
  }

  private configureRepeat(): void {
    if (this.repeatTimer) {
      clearInterval(this.repeatTimer);
      this.repeatTimer = null;
    }
    if (this.disposed || !this.config.enabled || !this.config.autoRepeatEnabled) return;
    if (this.config.autoRepeatMessages.length === 0) return;

    this.repeatTimer = setInterval(() => {
      if (this.disposed || !this.config.enabled || !this.config.autoRepeatEnabled) return;
      const msgs = this.config.autoRepeatMessages;
      if (msgs.length === 0) return;
      const msg = msgs[this.repeatIndex % msgs.length]!;
      this.repeatIndex++;
      this.enqueue(msg);
    }, Math.max(5000, this.config.autoRepeatIntervalMs));
  }

  public enqueue(message: string): void {
    const clean = message.trim();
    if (!clean || this.disposed || !this.config.enabled) return;
    if (this.queue.length >= 25) {
      this.onError('Sohbet kuyruğu dolu; mesaj düşürüldü (spam koruması).');
      return;
    }
    this.queue.push(clean);
    void this.drainQueue();
  }

  private async drainQueue(): Promise<void> {
    if (this.sending || this.disposed || !this.config.enabled) return;
    this.sending = true;
    try {
      while (this.queue.length > 0 && !this.disposed && this.config.enabled) {
        const waitMs = Math.max(0, this.config.minIntervalMs - (Date.now() - this.lastSentAt));
        if (waitMs > 0) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
        if (this.disposed || !this.config.enabled) break;
        const next = this.queue.shift();
        if (!next) continue;
        try {
          this.bot.chat(next);
          this.lastSentAt = Date.now();
          if (isSensitiveCommand(next)) {
            this.onOutboundLog(`>> ${next.split(/\s+/)[0]} [***GİZLİ***]`);
          } else {
            this.onOutboundLog(`>> ${next}`);
          }
        } catch (err) {
          this.onError(`Mesaj gönderilemedi: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } finally {
      this.sending = false;
    }
  }

  public handleIncoming(plainText: string, isPrivate: boolean): void {
    if (this.disposed || !this.config.enabled) return;
    const now = Date.now();

    for (const rule of this.config.autoResponders) {
      if (!rule.enabled) continue;
      if (rule.privateOnly && !isPrivate) continue;
      const last = this.responderCooldowns.get(rule.id) ?? 0;
      if (now - last < rule.cooldownMs) continue;

      let matched = false;
      try {
        if (rule.matchMode === 'exact') {
          matched = plainText.trim().toLowerCase() === rule.trigger.trim().toLowerCase();
        } else if (rule.matchMode === 'regex') {
          if (rule.trigger.length <= 128) {
            matched = new RegExp(rule.trigger, 'i').test(plainText);
          }
        } else {
          matched = plainText.toLowerCase().includes(rule.trigger.toLowerCase());
        }
      } catch {
        matched = false;
      }

      if (matched) {
        this.responderCooldowns.set(rule.id, now);
        this.enqueue(rule.response);
        break;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    if (this.repeatTimer) {
      clearInterval(this.repeatTimer);
      this.repeatTimer = null;
    }
  }
}
