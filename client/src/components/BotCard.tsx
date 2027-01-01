import React from 'react';
import {
  AlertTriangle,
  Compass,
  Heart,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Utensils,
} from 'lucide-react';
import type { BotFSMState, BotRuntimeSnapshot } from '@shared/types';

export function getFsmBadgeStyle(state: BotFSMState): { label: string; cls: string } {
  switch (state) {
    case 'ACTIVE':
      return { label: 'AKTİF', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' };
    case 'RESOLVING':
    case 'PINGING':
    case 'BRIDGING':
    case 'CONNECTING':
    case 'LOGGING_IN':
    case 'SPAWNING':
      return { label: state, cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' };
    case 'RECONNECTING':
      return { label: 'YENİDEN', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35' };
    case 'ERROR':
      return { label: 'HATA', cls: 'bg-red-500/15 text-red-300 border-red-500/40' };
    case 'STOPPED':
      return { label: 'DURDU', cls: 'bg-slate-700/40 text-slate-300 border-slate-600/40' };
    default:
      return { label: 'BAĞLI DEĞİL', cls: 'bg-slate-800/70 text-slate-400 border-slate-600/30' };
  }
}

interface BotCardProps {
  bot: BotRuntimeSnapshot;
  selected?: boolean;
  onStart: () => void;
  onStop: () => void;
  onReconnect: () => void;
  onManage: () => void;
  onDelete: () => void;
}

export const BotCard: React.FC<BotCardProps> = ({
  bot,
  selected,
  onStart,
  onStop,
  onReconnect,
  onManage,
  onDelete,
}) => {
  const badge = getFsmBadgeStyle(bot.state);
  const running =
    bot.state === 'ACTIVE' ||
    bot.state === 'CONNECTING' ||
    bot.state === 'BRIDGING' ||
    bot.state === 'RESOLVING' ||
    bot.state === 'PINGING' ||
    bot.state === 'LOGGING_IN' ||
    bot.state === 'SPAWNING' ||
    bot.state === 'RECONNECTING';

  const degradedPlugins = bot.pluginStatus.filter((p) => p.degraded);
  const hpPct = Math.max(0, Math.min(100, (bot.health / Math.max(1, bot.maxHealth)) * 100));
  const foodPct = Math.max(0, Math.min(100, (bot.food / 20) * 100));
  const xpPct = Math.max(0, Math.min(100, bot.xpProgress * 100));

  return (
    <div
      className={`hud-panel rounded-xl p-4 flex flex-col gap-3 transition border ${
        selected ? 'border-cyan-400/50 bg-slate-900/80' : 'hover:border-slate-400/25'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-100 truncate">{bot.profile.name}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 border border-slate-700/60">
              {bot.profile.group}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
            {bot.profile.host}:{bot.profile.port}
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold shrink-0 ${badge.cls}`}>
          {badge.label}
        </span>
      </div>

      {/* Version & Path Badges */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
        {bot.profile.versionPreference === 'AUTO' && (
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">AUTO</span>
        )}
        <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-200 border border-slate-600/40 tabular">
          {bot.activeVersion ?? (bot.profile.versionPreference === 'AUTO' ? 'Algılanacak' : bot.profile.versionPreference)}
          {bot.activeProtocol ? ` (#${bot.activeProtocol})` : ''}
        </span>
        {bot.connectionMode && (
          <span
            className={`px-1.5 py-0.5 rounded border ${
              bot.connectionMode === 'VIAPROXY'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
            }`}
          >
            {bot.connectionMode}
            {bot.viaProxyPort ? ` :${bot.viaProxyPort}` : ''}
          </span>
        )}
        {degradedPlugins.length > 0 && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
            title={degradedPlugins.map((p) => `${p.name}: ${p.reason ?? 'uyumsuz'}`).join('\n')}
          >
            <AlertTriangle className="w-3 h-3" />
            {degradedPlugins.length} eklenti sınırlı
          </span>
        )}
      </div>

      {/* Vitals Bars */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Heart className="w-3.5 h-3.5 text-red-400 shrink-0" />
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${hpPct}%` }} />
          </div>
          <span className="text-[11px] font-mono tabular text-slate-300 w-9 text-right">{bot.health.toFixed(0)}/20</span>
        </div>

        <div className="flex items-center gap-2">
          <Utensils className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-amber-500 transition-all duration-300" style={{ width: `${foodPct}%` }} />
          </div>
          <span className="text-[11px] font-mono tabular text-slate-300 w-9 text-right">{bot.food}/20</span>
        </div>

        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-cyan-400 transition-all duration-300" style={{ width: `${xpPct}%` }} />
          </div>
          <span className="text-[11px] font-mono tabular text-cyan-300 w-9 text-right">Lv.{bot.xpLevel}</span>
        </div>
      </div>

      {/* Telemetry Row */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-400/10 text-[10px] font-mono tabular">
        <div>
          <div className="text-slate-500">PING</div>
          <div className="text-slate-200">{bot.pingMs > 0 ? `${bot.pingMs} ms` : '--'}</div>
        </div>
        <div>
          <div className="text-slate-500">BOYUT</div>
          <div className="text-slate-200 truncate capitalize">{bot.dimension}</div>
        </div>
        <div>
          <div className="text-slate-500">KOORD</div>
          <div className="text-slate-200 truncate">
            {bot.position ? `${bot.position.x.toFixed(0)}, ${bot.position.y.toFixed(0)}, ${bot.position.z.toFixed(0)}` : '--'}
          </div>
        </div>
      </div>

      {/* Active Task / Device Code / Error Callout */}
      {bot.deviceCode && (
        <div className="px-2.5 py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-[11px] text-cyan-200">
          Microsoft Giriş Kodu: <strong className="font-mono select-all">{bot.deviceCode.userCode}</strong> —{' '}
          <a
            href={bot.deviceCode.verificationUri}
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-white"
          >
            {bot.deviceCode.verificationUri}
          </a>
        </div>
      )}

      {bot.activeTask && (
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-cyan-300 truncate">
          <Compass className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{bot.activeTask}</span>
        </div>
      )}

      {(bot.lastError || bot.lastKickReason) && !running && (
        <div className="px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-300 line-clamp-2">
          {bot.lastKickReason ?? bot.lastError}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-1.5 pt-1">
        {!running ? (
          <button
            type="button"
            onClick={onStart}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Başlat
          </button>
        ) : (
          <button
            type="button"
            onClick={onStop}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-medium cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            Durdur
          </button>
        )}

        <button
          type="button"
          onClick={onReconnect}
          className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-600/35 text-slate-300 cursor-pointer"
          title="Yeniden Bağlan"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onManage}
          className="p-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 cursor-pointer"
          title="Yönet / Canlı Kontrol"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onDelete}
          className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-red-500/20 border border-slate-600/35 hover:border-red-500/35 text-slate-400 hover:text-red-300 cursor-pointer"
          title="Profili Sil"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
