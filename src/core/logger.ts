import { EventEmitter } from 'node:events';
import type { LogEntry, LogLevel, LogSource } from '../shared/types.js';
import { redactSensitiveText } from '../shared/redact.js';

export interface LogEmitOptions {
  level: LogLevel;
  source: LogSource;
  message: string;
  botId?: string;
  botName?: string;
  raw?: string;
}

export class AppLogger extends EventEmitter {
  private readonly buffer: LogEntry[] = [];
  private maxBufferSize: number;
  private nextId = 1;

  constructor(maxBufferSize = 1000) {
    super();
    this.maxBufferSize = Math.max(100, Math.min(10000, maxBufferSize));
  }

  public setMaxBufferSize(size: number): void {
    this.maxBufferSize = Math.max(100, Math.min(10000, Math.trunc(size) || 1000));
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.splice(0, this.buffer.length - this.maxBufferSize);
    }
  }

  public log(opts: LogEmitOptions): LogEntry {
    const entry: LogEntry = {
      id: this.nextId++,
      timestamp: Date.now(),
      level: opts.level,
      source: opts.source,
      botId: opts.botId,
      botName: opts.botName,
      message: redactSensitiveText(opts.message),
      raw: opts.raw ? redactSensitiveText(opts.raw) : undefined,
    };

    this.buffer.push(entry);
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.splice(0, this.buffer.length - this.maxBufferSize);
    }

    this.emit('entry', entry);
    return entry;
  }

  public debug(source: LogSource, message: string, bot?: { id: string; name: string }): LogEntry {
    return this.log({ level: 'debug', source, message, botId: bot?.id, botName: bot?.name });
  }

  public info(source: LogSource, message: string, bot?: { id: string; name: string }, raw?: string): LogEntry {
    return this.log({ level: 'info', source, message, botId: bot?.id, botName: bot?.name, raw });
  }

  public warn(source: LogSource, message: string, bot?: { id: string; name: string }, raw?: string): LogEntry {
    return this.log({ level: 'warn', source, message, botId: bot?.id, botName: bot?.name, raw });
  }

  public error(source: LogSource, message: string, bot?: { id: string; name: string }, raw?: string): LogEntry {
    return this.log({ level: 'error', source, message, botId: bot?.id, botName: bot?.name, raw });
  }

  public getRecent(limit = 250, source?: LogSource, botId?: string): LogEntry[] {
    let items = this.buffer;
    if (source) {
      items = items.filter((e) => e.source === source);
    }
    if (botId) {
      items = items.filter((e) => e.botId === botId);
    }
    return items.slice(-Math.max(1, limit));
  }

  public clear(): void {
    this.buffer.length = 0;
  }
}

export const logger = new AppLogger(Number(process.env.LOG_BUFFER_SIZE ?? 1000) || 1000);
