import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { AutomationRule, BotProfile, LogEntry, PingResult } from '../../shared/types.js';
import type { StoredNotificationConfig } from '../automation/notifier.js';
import { redactSensitiveText } from '../../shared/redact.js';
import { botModulesConfigSchema, defaultBotModules, proxyConfigSchema } from '../../shared/schemas.js';

/** Fills in new module fields with defaults for profiles saved by older versions. */
function normalizeStoredProfile(raw: BotProfile): BotProfile {
  const modulesParsed = botModulesConfigSchema.safeParse(raw.modules ?? {});
  const proxyParsed = proxyConfigSchema.safeParse(raw.proxy ?? {});
  return {
    ...raw,
    proxy: proxyParsed.success ? proxyParsed.data : { type: 'none', host: '', port: 1080 },
    modules: modulesParsed.success ? modulesParsed.data : defaultBotModules(),
  };
}

export class AppDatabase {
  private readonly db: Database.Database;
  public readonly filePath: string;
  private logInsertCount = 0;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.db = new Database(this.filePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bot_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS server_cache (
        cache_key TEXT PRIMARY KEY,
        result_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS event_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        level TEXT NOT NULL,
        source TEXT NOT NULL,
        bot_id TEXT,
        bot_name TEXT,
        message TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_event_logs_ts ON event_logs(timestamp DESC);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  private static parseJson<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  // --- Bot Profiles ---
  public listBotProfiles(): BotProfile[] {
    const rows = this.db.prepare('SELECT data_json FROM bot_profiles ORDER BY created_at ASC').all() as Array<{
      data_json: string;
    }>;
    const out: BotProfile[] = [];
    for (const row of rows) {
      const parsed = AppDatabase.parseJson<BotProfile>(row.data_json);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') continue;
      out.push(normalizeStoredProfile(parsed));
    }
    return out;
  }

  public getBotProfile(id: string): BotProfile | null {
    const row = this.db.prepare('SELECT data_json FROM bot_profiles WHERE id = ?').get(id) as
      | { data_json: string }
      | undefined;
    if (!row) return null;
    const parsed = AppDatabase.parseJson<BotProfile>(row.data_json);
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeStoredProfile(parsed);
  }

  public upsertBotProfile(profile: BotProfile): void {
    this.db
      .prepare(
        `INSERT INTO bot_profiles (id, name, data_json, created_at, updated_at)
         VALUES (@id, @name, @dataJson, @createdAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run({
        id: profile.id,
        name: profile.name,
        dataJson: JSON.stringify(profile),
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
      });
  }

  public deleteBotProfile(id: string): boolean {
    const info = this.db.prepare('DELETE FROM bot_profiles WHERE id = ?').run(id);
    return info.changes > 0;
  }

  // --- Automation Rules ---
  public listRules(): AutomationRule[] {
    const rows = this.db.prepare('SELECT data_json FROM automation_rules ORDER BY created_at ASC').all() as Array<{
      data_json: string;
    }>;
    const out: AutomationRule[] = [];
    for (const row of rows) {
      const parsed = AppDatabase.parseJson<AutomationRule>(row.data_json);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.actions)) {
        out.push(parsed);
      }
    }
    return out;
  }

  public upsertRule(rule: AutomationRule): void {
    this.db
      .prepare(
        `INSERT INTO automation_rules (id, name, data_json, created_at, updated_at)
         VALUES (@id, @name, @dataJson, @createdAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run({
        id: rule.id,
        name: rule.name,
        dataJson: JSON.stringify(rule),
        createdAt: rule.createdAt,
        updatedAt: Date.now(),
      });
  }

  public deleteRule(id: string): boolean {
    const info = this.db.prepare('DELETE FROM automation_rules WHERE id = ?').run(id);
    return info.changes > 0;
  }

  // --- Server Ping Cache ---
  public cacheServerPing(result: PingResult): void {
    const key = `${result.inputHost.toLowerCase()}:${result.inputPort}`;
    this.db
      .prepare(
        `INSERT INTO server_cache (cache_key, result_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET result_json = excluded.result_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(result), Date.now());
  }

  public getCachedServerPings(limit = 20): PingResult[] {
    const rows = this.db
      .prepare('SELECT result_json FROM server_cache ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as Array<{ result_json: string }>;
    const out: PingResult[] = [];
    for (const row of rows) {
      const parsed = AppDatabase.parseJson<PingResult>(row.result_json);
      if (parsed && typeof parsed === 'object') out.push(parsed);
    }
    return out;
  }

  // --- Event Logs (persists warnings, errors, kicks, and system milestones) ---
  public appendEventLog(entry: LogEntry): void {
    if (entry.level === 'debug') return;
    this.db
      .prepare(
        `INSERT INTO event_logs (timestamp, level, source, bot_id, bot_name, message)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.timestamp,
        entry.level,
        entry.source,
        entry.botId ?? null,
        entry.botName ?? null,
        redactSensitiveText(entry.message).slice(0, 1000)
      );

    // Keep table bounded to last 5000 rows
    this.logInsertCount += 1;
    if (this.logInsertCount % 100 === 0) {
      this.db
        .prepare(
          `DELETE FROM event_logs WHERE id NOT IN (SELECT id FROM event_logs ORDER BY id DESC LIMIT 5000)`
        )
        .run();
    }
  }

  public getPersistedEvents(limit = 200, botId?: string): Array<Omit<LogEntry, 'raw'>> {
    const rows = (
      botId
        ? this.db
            .prepare(
              `SELECT id, timestamp, level, source, bot_id AS botId, bot_name AS botName, message
               FROM event_logs WHERE bot_id = ? ORDER BY id DESC LIMIT ?`
            )
            .all(botId, limit)
        : this.db
            .prepare(
              `SELECT id, timestamp, level, source, bot_id AS botId, bot_name AS botName, message
               FROM event_logs ORDER BY id DESC LIMIT ?`
            )
            .all(limit)
    ) as Array<Omit<LogEntry, 'raw'>>;
    return rows.reverse();
  }

  // --- Settings ---
  public getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as
      | { value_json: string }
      | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  public setSetting<T>(key: string, value: T): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), Date.now());
  }

  public getNotificationConfig(envDefaults: StoredNotificationConfig): StoredNotificationConfig {
    const stored = this.getSetting<Partial<StoredNotificationConfig> | null>('notifications', null);
    if (!stored || typeof stored !== 'object') return envDefaults;
    return {
      ...envDefaults,
      ...stored,
      events: {
        ...envDefaults.events,
        ...(stored.events && typeof stored.events === 'object' ? stored.events : {}),
      },
      rateLimitMs:
        typeof stored.rateLimitMs === 'number' && Number.isFinite(stored.rateLimitMs)
          ? Math.max(1000, stored.rateLimitMs)
          : envDefaults.rateLimitMs,
    };
  }

  public saveNotificationConfig(config: StoredNotificationConfig): void {
    this.setSetting('notifications', config);
  }

  public close(): void {
    try {
      this.db.close();
    } catch {
      // ignore
    }
  }
}
