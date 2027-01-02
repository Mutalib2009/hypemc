import React, { useMemo, useState } from 'react';
import { Navigation, Play, RefreshCw, Send, Square, Users } from 'lucide-react';
import type { BotRuntimeSnapshot } from '@shared/types';
import { api } from '../lib/api';
import { BotCard } from '../components/BotCard';

interface SwarmViewProps {
  bots: BotRuntimeSnapshot[];
  onSelectBot: (id: string) => void;
  onStartBot: (id: string) => void;
  onStopBot: (id: string) => void;
  onReconnectBot: (id: string) => void;
  onDeleteBot: (id: string) => void;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

export const SwarmView: React.FC<SwarmViewProps> = ({
  bots,
  onSelectBot,
  onStartBot,
  onStopBot,
  onReconnectBot,
  onDeleteBot,
  onNotify,
}) => {
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [swarmChat, setSwarmChat] = useState('');
  const [coordX, setCoordX] = useState('0');
  const [coordY, setCoordY] = useState('64');
  const [coordZ, setCoordZ] = useState('0');
  const [followPlayer, setFollowPlayer] = useState('');

  const groups = useMemo(() => {
    const set = new Set<string>(['Genel']);
    for (const b of bots) set.add(b.profile.group);
    return ['ALL', ...set];
  }, [bots]);

  const filtered = useMemo(
    () => (selectedGroup === 'ALL' ? bots : bots.filter((b) => b.profile.group === selectedGroup)),
    [bots, selectedGroup]
  );

  const runSwarm = async (payload: Record<string, unknown>, label: string) => {
    try {
      const res = await api.swarmAction({ group: selectedGroup, ...payload });
      onNotify('success', label, `${res.affected} bot etkilendi.`);
    } catch (err) {
      onNotify('error', label, err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="hud-panel rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400" />
            <h1 className="text-sm font-semibold text-slate-100">Swarm (Çoklu Bot) Kontrol Merkezi</h1>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGroup(g)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
                  selectedGroup === g
                    ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                    : 'bg-slate-900/70 border-slate-700/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {g === 'ALL' ? 'TÜMÜ' : g}
              </button>
            ))}
          </div>
        </div>

        {/* Bulk Lifecycle Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => runSwarm({ action: 'start' }, 'Kademeli Başlatma')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-medium cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Grubu Başlat (Kuyruk)
          </button>
          <button
            type="button"
            onClick={() => runSwarm({ action: 'stop' }, 'Toplu Durdurma')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-medium cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" /> Grubu Durdur
          </button>
          <button
            type="button"
            onClick={() => runSwarm({ action: 'reconnect' }, 'Toplu Yeniden Bağlanma')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Yeniden Bağla
          </button>
          <button
            type="button"
            onClick={() => runSwarm({ action: 'stop_move' }, 'Hareketi Durdur')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 text-xs font-medium cursor-pointer"
          >
            <Navigation className="w-3.5 h-3.5" /> Hareketi Durdur
          </button>
        </div>

        {/* Bulk Chat & Move */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-400/10">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!swarmChat.trim()) return;
              void runSwarm({ action: 'chat', message: swarmChat.trim() }, 'Toplu Mesaj');
              setSwarmChat('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={swarmChat}
              onChange={(e) => setSwarmChat(e.target.value)}
              placeholder="Toplu mesaj veya /komut..."
              className="hud-input flex-1 px-3 py-1.5 rounded-lg text-xs font-mono"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-cyan-200 text-xs cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const x = Number(coordX);
              const y = Number(coordY);
              const z = Number(coordZ);
              if (![x, y, z].every((value) => Number.isFinite(value))) {
                onNotify('warn', 'Toplu Yönlendirme', 'Geçerli X, Y, Z koordinatları girin.');
                return;
              }
              void runSwarm({ action: 'goto', x, y, z }, 'Toplu Yönlendirme');
            }}
            className="flex gap-1.5"
          >
            <input value={coordX} onChange={(e) => setCoordX(e.target.value)} placeholder="X" className="hud-input w-full px-2 py-1.5 rounded-lg text-xs font-mono tabular" />
            <input value={coordY} onChange={(e) => setCoordY(e.target.value)} placeholder="Y" className="hud-input w-full px-2 py-1.5 rounded-lg text-xs font-mono tabular" />
            <input value={coordZ} onChange={(e) => setCoordZ(e.target.value)} placeholder="Z" className="hud-input w-full px-2 py-1.5 rounded-lg text-xs font-mono tabular" />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-xs font-medium shrink-0 cursor-pointer"
            >
              Git
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!followPlayer.trim()) return;
              void runSwarm({ action: 'follow', targetPlayer: followPlayer.trim() }, 'Toplu Takip');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={followPlayer}
              onChange={(e) => setFollowPlayer(e.target.value)}
              placeholder="Takip edilecek oyuncu..."
              className="hud-input flex-1 px-3 py-1.5 rounded-lg text-xs font-mono"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-200 text-xs font-medium shrink-0 cursor-pointer"
            >
              Takip Et
            </button>
          </form>
        </div>
      </div>

      {/* Group Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filtered.map((bot) => (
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
      {filtered.length === 0 && (
        <div className="hud-panel rounded-xl p-8 text-center text-xs text-slate-400">
          Seçili grupta bot bulunamadı.
        </div>
      )}
    </div>
  );
};
