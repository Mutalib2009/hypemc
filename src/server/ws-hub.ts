import os from 'node:os';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { LogEntry, StateSnapshot, SystemMetrics, ViaProxyStatus, WsServerMessage } from '../shared/types.js';
import { wsClientMessageSchema } from '../shared/schemas.js';
import type { BotManager } from '../core/bot/bot-manager.js';
import { logger } from '../core/logger.js';
import { getProtocolRegistry } from '../core/version-engine/registry.js';
import type { ViaProxyManager } from '../core/viaproxy/manager.js';
import { isWsAuthorized } from './security.js';

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly metricsTimer: NodeJS.Timeout;
  private readonly clientLogFilters = new WeakMap<WebSocket, string>();
  private lastCpuTimes = this.sampleCpuTimes();
  private lastCpuPercent = 0;
  private readonly bootTime = Date.now();

  constructor(
    server: HttpServer,
    private readonly botManager: BotManager,
    private readonly viaProxy: ViaProxyManager,
    private readonly panelToken: string
  ) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (socket, req) => {
      if (!isWsAuthorized(req, this.panelToken)) {
        socket.close(4401, 'Unauthorized');
        return;
      }

      this.clientLogFilters.set(socket, 'all');
      void this.sendInitialSnapshot(socket);

      socket.on('message', (rawData) => {
        try {
          const text = rawData.toString('utf8');
          const json = JSON.parse(text) as unknown;
          const parsed = wsClientMessageSchema.safeParse(json);
          if (!parsed.success) {
            this.sendTo(socket, { type: 'error', payload: { message: 'Geçersiz WebSocket mesaj şeması.' } });
            return;
          }
          const msg = parsed.data;
          if (msg.type === 'subscribe_logs') {
            this.clientLogFilters.set(socket, msg.source);
          } else if (msg.type === 'send_chat') {
            const bot = this.botManager.getBot(msg.botId);
            if (!bot) {
              this.sendTo(socket, { type: 'error', payload: { message: `Bot bulunamadı: ${msg.botId}` } });
              return;
            }
            const ok = bot.sendChat(msg.message);
            if (!ok) {
              this.sendTo(socket, { type: 'error', payload: { message: 'Bot aktif değil; mesaj gönderilemedi.' } });
            }
          }
        } catch {
          this.sendTo(socket, { type: 'error', payload: { message: 'WebSocket JSON ayrıştırma hatası.' } });
        }
      });
    });

    this.botManager.on('bot_update', (snapshot) => {
      this.broadcast({ type: 'bot_update', payload: snapshot });
    });

    this.botManager.on('bot_removed', (id: string) => {
      this.broadcast({ type: 'bot_removed', payload: { id } });
    });

    this.viaProxy.on('status', (status: ViaProxyStatus) => {
      this.broadcast({ type: 'viaproxy', payload: status });
    });

    logger.on('entry', (entry: LogEntry) => {
      for (const client of this.wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        const filter = this.clientLogFilters.get(client) ?? 'all';
        if (filter === 'all' || filter === entry.source) {
          this.sendTo(client, { type: 'log', payload: entry });
        }
      }
    });

    this.metricsTimer = setInterval(() => {
      this.broadcast({ type: 'metrics', payload: this.collectMetrics() });
    }, 2000);
  }

  private sampleCpuTimes(): { idle: number; total: number } {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    return { idle, total };
  }

  public collectMetrics(): SystemMetrics {
    const current = this.sampleCpuTimes();
    const idleDelta = current.idle - this.lastCpuTimes.idle;
    const totalDelta = current.total - this.lastCpuTimes.total;
    if (totalDelta > 0) {
      this.lastCpuPercent = Math.max(0, Math.min(100, Number((((totalDelta - idleDelta) / totalDelta) * 100).toFixed(1))));
    }
    this.lastCpuTimes = current;

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const procMem = process.memoryUsage();
    const botMetrics = this.botManager.getMetrics();

    return {
      cpuPercent: this.lastCpuPercent,
      ramUsedMb: Math.round(usedMem / (1024 * 1024)),
      ramTotalMb: Math.round(totalMem / (1024 * 1024)),
      ramPercent: Math.round((usedMem / totalMem) * 100),
      processRssMb: Math.round(procMem.rss / (1024 * 1024)),
      processHeapUsedMb: Math.round(procMem.heapUsed / (1024 * 1024)),
      uptimeSec: Math.floor((Date.now() - this.bootTime) / 1000),
      ...botMetrics,
    };
  }

  private async sendInitialSnapshot(socket: WebSocket): Promise<void> {
    const viaProxy = await this.viaProxy.getStatus();
    const snapshot: StateSnapshot = {
      bots: this.botManager.getAllSnapshots(),
      viaProxy,
      metrics: this.collectMetrics(),
      recentLogs: logger.getRecent(300),
      registrySummary: getProtocolRegistry().getSummary(),
    };
    this.sendTo(socket, { type: 'snapshot', payload: snapshot });
  }

  public sendNotification(level: 'info' | 'warn' | 'error' | 'success', title: string, message: string): void {
    this.broadcast({ type: 'notification', payload: { level, title, message } });
  }

  private sendTo(socket: WebSocket, msg: WsServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: WsServerMessage): void {
    const data = JSON.stringify(msg);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(data);
      }
    }
  }

  public close(): void {
    clearInterval(this.metricsTimer);
    for (const client of this.wss.clients) {
      try {
        client.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.wss.close();
  }
}
