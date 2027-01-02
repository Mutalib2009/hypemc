import type { NotificationSettings } from '../../shared/types.js';
import { redactSensitiveText } from '../../shared/redact.js';
import { logger } from '../logger.js';

export interface StoredNotificationConfig {
  discordEnabled: boolean;
  discordWebhookUrl: string;
  telegramEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  events: {
    join: boolean;
    kick: boolean;
    death: boolean;
    lowHealth: boolean;
    error: boolean;
  };
  rateLimitMs: number;
}

export class NotificationService {
  private lastSentAt = new Map<string, number>();
  private config: StoredNotificationConfig;

  constructor(initial: StoredNotificationConfig) {
    this.config = initial;
  }

  public updateConfig(next: StoredNotificationConfig): void {
    this.config = next;
  }

  public getRawConfig(): StoredNotificationConfig {
    return this.config;
  }

  public getPublicSettings(): NotificationSettings {
    return {
      discordEnabled: this.config.discordEnabled,
      discordWebhookUrlConfigured: Boolean(this.config.discordWebhookUrl.trim()),
      telegramEnabled: this.config.telegramEnabled,
      telegramBotTokenConfigured: Boolean(this.config.telegramBotToken.trim()),
      telegramChatId: this.config.telegramChatId,
      events: { ...this.config.events },
      rateLimitMs: this.config.rateLimitMs,
    };
  }

  public async notify(
    eventKey: 'join' | 'kick' | 'death' | 'lowHealth' | 'error' | 'custom',
    title: string,
    message: string
  ): Promise<void> {
    if (eventKey !== 'custom' && !this.config.events[eventKey]) {
      return;
    }

    const now = Date.now();
    const rateKey = `${eventKey}:${title}`;
    const prev = this.lastSentAt.get(rateKey) ?? 0;
    if (now - prev < Math.max(1000, this.config.rateLimitMs)) {
      return;
    }
    if (this.lastSentAt.size > 500) {
      for (const [k, ts] of this.lastSentAt) {
        if (now - ts > 60 * 60 * 1000) this.lastSentAt.delete(k);
      }
    }
    this.lastSentAt.set(rateKey, now);

    const safeTitle = redactSensitiveText(title);
    const safeMsg = redactSensitiveText(message);

    if (this.config.discordEnabled && this.config.discordWebhookUrl.trim()) {
      void this.sendDiscord(safeTitle, safeMsg);
    }

    if (
      this.config.telegramEnabled &&
      this.config.telegramBotToken.trim() &&
      this.config.telegramChatId.trim()
    ) {
      void this.sendTelegram(safeTitle, safeMsg);
    }
  }

  private async sendDiscord(title: string, message: string): Promise<void> {
    try {
      const url = this.config.discordWebhookUrl.trim();
      if (!/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url)) {
        logger.warn('error', 'Geçersiz Discord webhook URL biçimi.');
        return;
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'HypeMC Ultimate',
          embeds: [
            {
              title,
              description: message,
              color: 0x06b6d4,
              timestamp: new Date().toISOString(),
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        logger.warn('error', `Discord bildirimi başarısız: HTTP ${res.status}`);
      }
    } catch (err) {
      logger.warn('error', `Discord webhook hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async sendTelegram(title: string, message: string): Promise<void> {
    try {
      const token = this.config.telegramBotToken.trim();
      const chatId = this.config.telegramChatId.trim();
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Plain text avoids Telegram "can't parse entities" errors on names with _ or *.
        body: JSON.stringify({
          chat_id: chatId,
          text: `${title}\n${message}`,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        logger.warn('error', `Telegram bildirimi başarısız: HTTP ${res.status}`);
      }
    } catch (err) {
      logger.warn('error', `Telegram bildirim hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
