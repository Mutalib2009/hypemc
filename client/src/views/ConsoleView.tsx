import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Search, Send, Terminal, Trash2, Unlock } from 'lucide-react';
import type { BotRuntimeSnapshot, LogEntry, LogSource } from '@shared/types';
import { api } from '../lib/api';
import { MinecraftText } from '../lib/mc-format';

interface ConsoleViewProps {
  bots: BotRuntimeSnapshot[];
  logs: LogEntry[];
  onClearLogs: () => void;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

const SOURCES: Array<{ id: 'all' | LogSource; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'chat', label: 'Chat' },
  { id: 'system', label: 'Sistem' },
  { id: 'protocol', label: 'Protokol' },
  { id: 'viaproxy', label: 'ViaProxy' },
  { id: 'error', label: 'Hata' },
];

export const ConsoleView: React.FC<ConsoleViewProps> = ({ bots, logs, onClearLogs, onNotify }) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | LogSource>('all');
  const [botFilter, setBotFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [targetBotId, setTargetBotId] = useState(bots[0]?.id ?? '');
  const [command, setCommand] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!targetBotId || !bots.some((b) => b.id === targetBotId)) {
      setTargetBotId(bots[0]?.id ?? '');
    }
    if (botFilter !== 'all' && !bots.some((b) => b.id === botFilter)) {
      setBotFilter('all');
    }
  }, [bots, targetBotId, botFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
      if (botFilter !== 'all' && entry.botId !== botFilter) return false;
      if (q && !entry.message.toLowerCase().includes(q) && !(entry.botName ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, sourceFilter, botFilter, query]);

  useEffect(() => {
    if (autoScroll) {
      endRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [filtered.length, autoScroll]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = command.trim();
    if (!clean || !targetBotId) return;
    try {
      await api.sendChat(targetBotId, clean);
      setCommand('');
    } catch (err) {
      onNotify('error', 'Gönderim Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="hud-panel rounded-xl flex flex-col h-[calc(100vh-8rem)] min-h-[460px] overflow-hidden">
      {/* Toolbar */}
      <div className="p-3 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-cyan-400" />
          <h1 className="text-xs font-semibold text-slate-100">Canlı Konsol & Sohbet</h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSourceFilter(s.id)}
              className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                sourceFilter === s.id
                  ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                  : 'bg-slate-900/70 border-slate-700/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ara..."
              className="hud-input pl-7 pr-2 py-1 rounded text-[11px] font-mono w-32 sm:w-44"
            />
          </div>

          <select
            value={botFilter}
            onChange={(e) => setBotFilter(e.target.value)}
            className="hud-input px-2 py-1 rounded text-[11px] font-mono"
          >
            <option value="all">Tüm Botlar</option>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.profile.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`p-1.5 rounded border cursor-pointer ${
              autoScroll
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-slate-800 border-slate-600/40 text-slate-400'
            }`}
            title={autoScroll ? 'Otomatik kaydırma açık' : 'Otomatik kaydırma kilitli'}
          >
            {autoScroll ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onClearLogs}
            className="p-1.5 rounded bg-slate-800 hover:bg-red-500/20 border border-slate-600/40 text-slate-400 hover:text-red-300 cursor-pointer"
            title="Görünümü temizle"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Log Stream */}
      <div className="flex-1 overflow-y-auto p-3 bg-[#05080F]/90 font-mono text-[11.5px] leading-relaxed space-y-1">
        {filtered.length === 0 ? (
          <div className="text-slate-500 text-center py-12">Filtreye uyan kayıt bulunamadı.</div>
        ) : (
          filtered.map((entry) => {
            const srcColor =
              entry.source === 'error'
                ? 'text-red-400'
                : entry.source === 'viaproxy'
                ? 'text-amber-400'
                : entry.source === 'protocol'
                ? 'text-cyan-400'
                : entry.source === 'chat'
                ? 'text-emerald-400'
                : 'text-slate-400';

            return (
              <div key={entry.id} className="flex items-start gap-2 hover:bg-slate-900/40 px-1.5 rounded">
                <span className="text-slate-600 tabular shrink-0 select-none">
                  {new Date(entry.timestamp).toLocaleTimeString('tr-TR')}
                </span>
                <span className={`uppercase text-[10px] w-16 shrink-0 ${srcColor}`}>[{entry.source}]</span>
                {entry.botName && <span className="text-slate-300 shrink-0 font-semibold">{entry.botName}</span>}
                <div className={`min-w-0 break-words ${entry.level === 'error' ? 'text-red-300' : entry.level === 'warn' ? 'text-amber-200' : 'text-slate-200'}`}>
                  {entry.raw ? <MinecraftText text={entry.raw} /> : entry.message}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Command Input Bar */}
      <form onSubmit={handleSend} className="p-2.5 border-t border-slate-400/15 flex items-center gap-2 bg-slate-950/70">
        <select
          value={targetBotId}
          onChange={(e) => setTargetBotId(e.target.value)}
          className="hud-input px-2.5 py-2 rounded-lg text-xs font-mono shrink-0"
        >
          {bots.length === 0 && <option value="">Bot yok</option>}
          {bots.map((b) => (
            <option key={b.id} value={b.id}>
              {b.profile.name}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="Sohbet mesajı veya /komut gönder (/login içerikleri loglarda maskelenir)..."
          className="hud-input flex-1 px-3 py-2 rounded-lg text-xs font-mono"
        />

        <button
          type="submit"
          disabled={!targetBotId || !command.trim()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          Gönder
        </button>
      </form>
    </div>
  );
};
