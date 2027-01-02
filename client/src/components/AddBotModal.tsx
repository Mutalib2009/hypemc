import React, { useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Radar, Search, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { PingResult, ProtocolEntry } from '@shared/types';
import { api } from '../lib/api';
import { MinecraftText } from '../lib/mc-format';

interface AddBotModalProps {
  open: boolean;
  versions: ProtocolEntry[];
  onClose: () => void;
  onCreated: () => void;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

export const AddBotModal: React.FC<AddBotModalProps> = ({ open, versions, onClose, onCreated, onNotify }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('HypeBot_1');
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState(25565);
  const [group, setGroup] = useState('Genel');
  const [authMode, setAuthMode] = useState<'offline' | 'microsoft'>('offline');
  const [versionPreference, setVersionPreference] = useState('AUTO');
  const [versionSearch, setVersionSearch] = useState('');
  const [proxyType, setProxyType] = useState<'none' | 'socks4' | 'socks5' | 'http'>('none');
  const [proxyHost, setProxyHost] = useState('');
  const [proxyPort, setProxyPort] = useState(1080);
  const [startupCommands, setStartupCommands] = useState('');
  const [autoReconnect, setAutoReconnect] = useState(true);
  const [autoStart, setAutoStart] = useState(false);

  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredVersions = useMemo(() => {
    const q = versionSearch.trim().toLowerCase();
    if (!q) return versions;
    return versions.filter(
      (v) =>
        v.version.toLowerCase().includes(q) ||
        String(v.protocol).includes(q) ||
        v.mode.toLowerCase().includes(q)
    );
  }, [versions, versionSearch]);

  if (!open) return null;

  const handlePing = async () => {
    setPinging(true);
    setPingError(null);
    setPingResult(null);
    try {
      const res = await api.pingServer(host.trim(), Number(port) || 25565);
      setPingResult(res);
    } catch (err) {
      setPingError(err instanceof Error ? err.message : 'Sunucu pinglenemedi');
    } finally {
      setPinging(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (proxyType !== 'none' && !proxyHost.trim()) {
      onNotify('warn', 'Proxy Adresi Gerekli', 'Proxy türü seçildi; proxy adresi girin veya proxy türünü kapatın.');
      return;
    }
    setSubmitting(true);
    try {
      const macros = startupCommands
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((command, idx) => ({ delayMs: idx === 0 ? 2500 : 1800, command }));

      const created = await api.createBot({
        name: name.trim() || username.trim(),
        username: username.trim(),
        host: host.trim(),
        port: Number(port) || 25565,
        group: group.trim() || 'Genel',
        authMode,
        versionPreference,
        autoReconnect,
        proxy: { type: proxyType, host: proxyHost.trim(), port: Number(proxyPort) || 1080 },
        modules: {
          startupMacros: macros,
        },
      });
      if (autoStart) {
        await api.startBot(created.id);
      }
      onNotify('success', 'Bot Eklendi', `${created.profile.name} (${created.profile.host}:${created.profile.port})`);
      onCreated();
      onClose();
    } catch (err) {
      onNotify('error', 'Ekleme Hatası', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto hud-panel-strong rounded-2xl border border-slate-400/20 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-400/15 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">Yeni Bot & Hızlı Bağlantı</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Akıllı AUTO modu sunucuyu pingler ve NATIVE veya ViaProxy köprüsünü otomatik seçer.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Server Host / Port + Ping button */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Sunucu Adresi (Host / Domain)</label>
            <input
              type="text"
              required
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="play.example.com"
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Port</label>
            <input
              type="number"
              required
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono tabular"
            />
          </div>
          <div className="sm:col-span-4 flex items-end">
            <button
              type="button"
              onClick={handlePing}
              disabled={pinging || !host.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-cyan-200 text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              {pinging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radar className="w-3.5 h-3.5" />}
              Ping'le & Test Et
            </button>
          </div>
        </div>

        {/* Ping Preview Card */}
        {pingError && (
          <div className="rounded-xl p-3 border border-red-500/35 bg-red-500/10 text-xs text-red-300 flex items-center gap-2">
            <TriangleAlert className="w-4 h-4 shrink-0" />
            <span>{pingError}</span>
          </div>
        )}

        {pingResult && (
          <div className="rounded-xl p-3.5 border border-cyan-500/30 bg-slate-900/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-semibold text-slate-100">
                  {pingResult.resolvedHost}:{pingResult.resolvedPort}
                </span>
                {pingResult.srvUsed && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    SRV
                  </span>
                )}
              </div>
              <span className="text-[11px] font-mono tabular text-emerald-300">{pingResult.latencyMs} ms</span>
            </div>

            <div className="text-xs bg-black/35 rounded-lg p-2 font-mono leading-relaxed">
              <MinecraftText text={pingResult.motdRaw || pingResult.motdPlain || 'MOTD yok'} />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200">
                Banner: {pingResult.versionName}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-cyan-300 tabular">
                Protokol: {pingResult.protocol ?? '?'}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 tabular">
                Oyuncu: {pingResult.playersOnline ?? '?'}/{pingResult.playersMax ?? '?'}
              </span>
              <span
                className={`px-2 py-0.5 rounded border font-semibold ${
                  pingResult.recommendedMode === 'VIAPROXY'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                }`}
              >
                Önerilen: {pingResult.recommendedVersion} ({pingResult.recommendedMode})
              </span>
            </div>

            {pingResult.warnings.length > 0 && (
              <div className="space-y-1">
                {pingResult.warnings.map((w, i) => (
                  <div key={i} className="text-[11px] text-amber-300/90 flex items-start gap-1.5">
                    <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Identity */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Kullanıcı Adı</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Görünen Ad (Opsiyonel)</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={username}
              className="hud-input w-full px-3 py-2 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Grup</label>
            <input
              type="text"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="hud-input w-full px-3 py-2 rounded-lg text-xs"
            />
          </div>
        </div>

        {/* Auth & Version Picker */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Kimlik Doğrulama</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAuthMode('offline')}
                className={`py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                  authMode === 'offline'
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                    : 'bg-slate-900/60 border-slate-700/60 text-slate-400'
                }`}
              >
                Offline / Yerel
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('microsoft')}
                className={`py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                  authMode === 'microsoft'
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-slate-900/60 border-slate-700/60 text-slate-400'
                }`}
              >
                Microsoft OAuth
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">
              Sürüm Seçimi <span className="text-cyan-400 font-mono">({versionPreference})</span>
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={versionSearch}
                onChange={(e) => setVersionSearch(e.target.value)}
                placeholder="Sürüm veya protokol ara (örn. 26.4.1, 779)"
                className="hud-input w-full pl-8 pr-3 py-2 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* Version Grid Selector */}
        <div className="rounded-xl border border-slate-400/15 bg-slate-950/60 p-2 max-h-36 overflow-y-auto flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setVersionPreference('AUTO')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
              versionPreference === 'AUTO'
                ? 'bg-cyan-500/25 border-cyan-400/50 text-cyan-200 font-semibold'
                : 'bg-slate-900 border-slate-700/60 text-slate-300 hover:border-cyan-500/40'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            AUTO (Önerilen)
          </button>
          {filteredVersions.slice(0, 60).map((entry) => (
            <button
              key={entry.version}
              type="button"
              onClick={() => setVersionPreference(entry.version)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono border tabular cursor-pointer ${
                versionPreference === entry.version
                  ? entry.mode === 'VIAPROXY'
                    ? 'bg-amber-500/25 border-amber-400/55 text-amber-200 font-semibold'
                    : 'bg-emerald-500/25 border-emerald-400/55 text-emerald-200 font-semibold'
                  : 'bg-slate-900/90 border-slate-700/50 text-slate-300 hover:border-slate-500'
              }`}
              title={`Protokol ${entry.protocol} • ${entry.mode}`}
            >
              {entry.version}
              <span className={`ml-1 text-[9px] ${entry.mode === 'VIAPROXY' ? 'text-amber-400' : 'text-emerald-400'}`}>
                {entry.mode === 'VIAPROXY' ? 'VP' : 'N'}
              </span>
            </button>
          ))}
        </div>

        {/* Optional Proxy & Startup Macro */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Proxy Tipi</label>
            <select
              value={proxyType}
              onChange={(e) => setProxyType(e.target.value as 'none' | 'socks4' | 'socks5' | 'http')}
              className="hud-input w-full px-2.5 py-2 rounded-lg text-xs"
            >
              <option value="none">Yok (Direkt)</option>
              <option value="socks5">SOCKS5</option>
              <option value="socks4">SOCKS4</option>
              <option value="http">HTTP CONNECT</option>
            </select>
          </div>
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Proxy Host</label>
            <input
              type="text"
              disabled={proxyType === 'none'}
              value={proxyHost}
              onChange={(e) => setProxyHost(e.target.value)}
              placeholder="127.0.0.1"
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono disabled:opacity-40"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Proxy Port</label>
            <input
              type="number"
              disabled={proxyType === 'none'}
              value={proxyPort}
              onChange={(e) => setProxyPort(Number(e.target.value))}
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono tabular disabled:opacity-40"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-300 mb-1">
            Başlangıç Komut Makrosu (her satıra bir komut; şifreler otomatik sansürlenir)
          </label>
          <textarea
            rows={2}
            value={startupCommands}
            onChange={(e) => setStartupCommands(e.target.value)}
            placeholder={'/login sifrem\n/server survival'}
            className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-400/15">
          <div className="flex items-center gap-4 text-xs text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="accent-cyan-500"
              />
              Oto Yeniden Bağlan
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="accent-emerald-500"
              />
              Hemen Başlat
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/45 text-cyan-100 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Botu Kaydet
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
