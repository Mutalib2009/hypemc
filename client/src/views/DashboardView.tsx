import React from 'react';
import { Activity, AlertTriangle, Bot, Cpu, GitBranch, Plus, ShieldCheck } from 'lucide-react';
import type { BotRuntimeSnapshot, LogEntry, SystemMetrics, ViaProxyStatus } from '@shared/types';
import { BotCard } from '../components/BotCard';

interface DashboardViewProps {
  bots: BotRuntimeSnapshot[];
  metrics: SystemMetrics;
  viaProxy: ViaProxyStatus | null;
  recentLogs: LogEntry[];
  registrySummary: { totalVersions: number; nativeCount: number; viaProxyCount: number; updatedAt: string } | null;
  onAddBot: () => void;
  onSelectBot: (id: string) => void;
  onStartBot: (id: string) => void;
  onStopBot: (id: string) => void;
  onReconnectBot: (id: string) => void;
  onDeleteBot: (id: string) => void;
  onOpenVersions: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  bots,
  metrics,
  viaProxy,
  recentLogs,
  registrySummary,
  onAddBot,
  onSelectBot,
  onStartBot,
  onStopBot,
  onReconnectBot,
  onDeleteBot,
  onOpenVersions,
}) => {
  return (
    <div className="space-y-4">
      {/* Warning banner when ViaProxy missing or Java < 25 */}
      {viaProxy && (!viaProxy.jarExists || !viaProxy.javaInstalled || viaProxy.javaWarning) && (
        <div className="hud-panel rounded-xl px-4 py-3 border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              {!viaProxy.jarExists
                ? 'ViaProxy.jar henüz indirilmedi. 1.8–26.1 NATIVE sunucular doğrudan çalışır; 26.2–26.4.1 / 1.7.x için ViaProxy indirin.'
                : viaProxy.javaWarning}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenVersions}
            className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-medium cursor-pointer"
          >
            Sürüm Motorunu Aç
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="hud-panel rounded-xl p-4 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>AKTİF BOT</span>
            <Bot className="w-4 h-4 text-emerald-400 drop-shadow-[0_0_6px_rgba(43,255,179,0.85)]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular text-slate-100">
            {metrics.activeBots}
            <span className="text-sm font-normal text-slate-500"> / {metrics.totalBots}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono tabular">
            Kuyruk: {metrics.queuedStarts} • Ort. Ping: {metrics.avgPingMs > 0 ? `${metrics.avgPingMs}ms` : '--'}
          </div>
        </div>

        <div className="hud-panel rounded-xl p-4 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-400 to-transparent" />
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>SİSTEM YÜKÜ</span>
            <Cpu className="w-4 h-4 text-cyan-300 drop-shadow-[0_0_6px_rgba(34,230,255,0.9)]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular text-slate-100">
            {metrics.cpuPercent.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono tabular">
            Node RSS: {metrics.processRssMb} MB • RAM: {metrics.ramPercent}%
          </div>
        </div>

        <div className="hud-panel rounded-xl p-4 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>SÜRÜM KAPSAMI</span>
            <GitBranch className="w-4 h-4 text-amber-300 drop-shadow-[0_0_6px_rgba(255,181,51,0.85)]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular text-slate-100">
            {registrySummary?.totalVersions ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono tabular">
            {registrySummary?.nativeCount ?? 0} NATIVE • {registrySummary?.viaProxyCount ?? 0} VIAPROXY
          </div>
        </div>

        <div className="hud-panel rounded-xl p-4 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400 to-transparent" />
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>VIAPROXY HAVUZU</span>
            <ShieldCheck className="w-4 h-4 text-fuchsia-300 drop-shadow-[0_0_6px_rgba(255,77,216,0.85)]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular text-slate-100">
            {viaProxy?.instances.filter((i) => i.status === 'ready').length ?? 0}
            <span className="text-sm font-normal text-slate-500"> köprü</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono">
            Java {viaProxy?.javaMajor ?? 'Yok'} • {viaProxy?.jarExists ? 'JAR Hazır' : 'JAR Eksik'}
          </div>
        </div>
      </div>

      {/* Bots Grid or Empty State */}
      <div className="flex items-center justify-between">
        <h1 className="text-sm font-semibold text-slate-100 tracking-wide uppercase">Aktif Profiller</h1>
        <button
          type="button"
          onClick={onAddBot}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500/25 to-fuchsia-500/20 hover:from-cyan-500/35 hover:to-fuchsia-500/30 border border-cyan-400/45 text-cyan-100 text-xs font-medium cursor-pointer shadow-[0_0_18px_-8px_rgba(34,230,255,0.85)]"
        >
          <Plus className="w-3.5 h-3.5" />
          Yeni Bot
        </button>
      </div>

      {bots.length === 0 ? (
        <div className="hud-panel rounded-2xl p-10 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-fuchsia-500/20 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_26px_-8px_rgba(34,230,255,0.8)]">
            <Bot className="w-6 h-6 text-cyan-300" />
          </div>
          <div className="text-sm font-semibold text-slate-100">Henüz kayıtlı bot yok</div>
          <p className="text-xs text-slate-400 max-w-md">
            İlk botunuzu ekleyip <strong>AUTO</strong> sürüm modunu seçin; sistem sunucuyu SRV/SLP ile algılar ve
            NATIVE veya ViaProxy köprüsünü otomatik başlatır.
          </p>
          <button
            type="button"
            onClick={onAddBot}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500/30 to-fuchsia-500/25 hover:from-cyan-500/40 hover:to-fuchsia-500/35 border border-cyan-400/50 text-cyan-50 text-xs font-semibold cursor-pointer shadow-[0_0_24px_-8px_rgba(34,230,255,0.8),0_0_20px_-10px_rgba(255,77,216,0.7)]"
          >
            <Plus className="w-4 h-4" />
            İlk Botu Ekle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {bots.map((bot) => (
            <BotCard
              key={bot.id}
              bot={bot}
              onStart={() => onStartBot(bot.id)}
              onStop={() => onStopBot(bot.id)}
              onReconnect={() => onReconnectBot(bot.id)}
              onManage={() => onSelectBot(bot.id)}
              onDelete={() => onDeleteBot(bot.id)}
            />
          ))}
        </div>
      )}

      {/* Recent Events */}
      <div className="hud-panel rounded-xl p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 mb-3">
          <Activity className="w-4 h-4 text-cyan-400" />
          <span>Son Olaylar</span>
        </div>
        <div className="space-y-1.5 max-h-48 overflow-y-auto font-mono text-[11px]">
          {recentLogs.length === 0 ? (
            <div className="text-slate-500 py-4 text-center">Henüz olay kaydı yok.</div>
          ) : (
            recentLogs
              .slice(-10)
              .reverse()
              .map((log) => (
                <div key={log.id} className="flex items-start gap-2 border-b border-slate-400/5 pb-1">
                  <span className="text-slate-500 tabular shrink-0">
                    {new Date(log.timestamp).toLocaleTimeString('tr-TR')}
                  </span>
                  <span
                    className={`uppercase text-[10px] shrink-0 w-16 ${
                      log.level === 'error'
                        ? 'text-red-400'
                        : log.level === 'warn'
                        ? 'text-amber-400'
                        : log.source === 'protocol'
                        ? 'text-cyan-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    [{log.source}]
                  </span>
                  {log.botName && <span className="text-slate-300 shrink-0">{log.botName}:</span>}
                  <span className="text-slate-200 break-words min-w-0">{log.message}</span>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};
