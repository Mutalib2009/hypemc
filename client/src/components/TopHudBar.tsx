import React from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  LogOut,
  Menu,
  OctagonAlert,
  Play,
  Plus,
  Radio,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SystemMetrics, ViaProxyStatus } from '@shared/types';

interface TopHudBarProps {
  connected: boolean;
  authRequired: boolean;
  metrics: SystemMetrics;
  viaProxy: ViaProxyStatus | null;
  onToggleMobileMenu: () => void;
  onOpenAddBot: () => void;
  onStartAll: () => void;
  onStopAll: () => void;
  onKillSwitch: () => void;
  onLogout: () => void;
}

export const TopHudBar: React.FC<TopHudBarProps> = ({
  connected,
  authRequired,
  metrics,
  viaProxy,
  onToggleMobileMenu,
  onOpenAddBot,
  onStartAll,
  onStopAll,
  onKillSwitch,
  onLogout,
}) => {
  const vpStatus = viaProxy?.overallStatus ?? 'missing';
  const vpLabel =
    vpStatus === 'running'
      ? `Çalışıyor (${viaProxy?.instances.filter((i) => i.status === 'ready').length ?? 0})`
      : vpStatus === 'ready'
      ? 'Hazır'
      : vpStatus === 'stopped'
      ? 'Kapalı'
      : 'Eksik';

  const vpColor =
    vpStatus === 'running'
      ? 'text-amber-400 border-amber-500/30 bg-amber-500/10'
      : vpStatus === 'ready'
      ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
      : vpStatus === 'missing'
      ? 'text-red-400 border-red-500/30 bg-red-500/10'
      : 'text-slate-300 border-slate-600/40 bg-slate-800/50';

  const firstPort = viaProxy?.instances.find((i) => i.status === 'ready')?.localPort;

  return (
    <header className="hud-panel-strong sticky top-0 z-30 h-14 px-3 lg:px-4 flex items-center justify-between gap-2 border-b border-cyan-400/20 shadow-[0_10px_30px_-18px_rgba(34,230,255,0.55)]">
      {/* Left: Mobile toggle + live stats */}
      <div className="flex items-center gap-2 lg:gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          className="lg:hidden p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700/70 text-slate-200 border border-slate-600/30 cursor-pointer"
          aria-label="Menüyü aç/kapat"
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* WS status dot */}
        <div
          className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono tabular shrink-0 ${
            connected
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-300'
          }`}
          title={connected ? 'Gerçek zamanlı bağlantı aktif' : 'WebSocket yeniden bağlanıyor'}
        >
          {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5 animate-pulse-soft" />}
          <span className="hidden sm:inline">{connected ? 'LIVE' : 'OFF'}</span>
        </div>

        {/* Bot counter */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/70 border border-slate-400/15 text-[11px] font-mono tabular shrink-0">
          <Activity className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-emerald-300 font-semibold">{metrics.activeBots}</span>
          <span className="text-slate-500">/</span>
          <span className="text-slate-200">{metrics.totalBots}</span>
          <span className="hidden md:inline text-slate-400">BOT</span>
          {metrics.queuedStarts > 0 && (
            <span className="ml-1 text-cyan-300 text-[10px]">+{metrics.queuedStarts}Q</span>
          )}
        </div>

        {/* CPU / RAM */}
        <div className="hidden xl:flex items-center gap-3 px-2.5 py-1 rounded-md bg-slate-900/70 border border-slate-400/15 text-[11px] font-mono tabular">
          <span className="flex items-center gap-1 text-slate-300">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            {metrics.cpuPercent.toFixed(1)}%
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1 text-slate-300">
            <HardDrive className="w-3.5 h-3.5 text-amber-400" />
            {metrics.processRssMb} MB
            <span className="text-slate-500">({metrics.ramPercent}%)</span>
          </span>
        </div>

        {/* ViaProxy status */}
        <div
          className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono tabular shrink-0 ${vpColor}`}
          title={viaProxy?.javaWarning ?? 'ViaProxy köprü durumu'}
        >
          <Radio className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">ViaProxy:</span>
          <span>{vpLabel}</span>
          {firstPort && <span className="text-amber-200">:{firstPort}</span>}
        </div>

        {/* Avg Ping */}
        <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/70 border border-slate-400/15 text-[11px] font-mono tabular text-cyan-300 shrink-0">
          <span>{metrics.avgPingMs > 0 ? `${metrics.avgPingMs}ms` : '--ms'}</span>
        </div>
      </div>

      {/* Right: Quick actions & Kill Switch */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenAddBot}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500/25 to-purple-500/20 hover:from-cyan-500/35 hover:to-purple-500/30 border border-cyan-400/45 text-cyan-100 text-xs font-medium transition cursor-pointer shadow-[0_0_18px_-8px_rgba(34,230,255,0.85)]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Bot Ekle</span>
        </button>

        <button
          type="button"
          onClick={onStartAll}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium transition cursor-pointer"
          title="Tüm botları kademeli başlat"
        >
          <Play className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Tümünü Başlat</span>
        </button>

        <button
          type="button"
          onClick={onStopAll}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-500/30 text-slate-200 text-xs font-medium transition cursor-pointer"
          title="Tüm botları durdur"
        >
          <Square className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Durdur</span>
        </button>

        <button
          type="button"
          onClick={onKillSwitch}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-red-600/35 to-fuchsia-600/30 hover:from-red-600/50 hover:to-fuchsia-600/45 border border-red-500/60 text-red-100 text-xs font-semibold transition cursor-pointer shadow-[0_0_22px_-7px_rgba(255,45,111,0.9)]"
          title="Acil Durdurma — Tüm botları ve kuyruğu anında kes"
        >
          <OctagonAlert className="w-3.5 h-3.5 text-red-400" />
          <span className="hidden sm:inline">KILL</span>
        </button>

        {authRequired && (
          <button
            type="button"
            onClick={onLogout}
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-500/30 text-slate-300 hover:text-cyan-200 transition cursor-pointer"
            title="Panel oturumunu kilitle (Token sıfırla)"
            aria-label="Oturumu kilitle"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
};
