import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  GitBranch,
  Loader2,
  Radar,
  Search,
  Square,
  TriangleAlert,
} from 'lucide-react';
import type { PingResult, ProtocolEntry, ViaProxyStatus } from '@shared/types';
import { api } from '../lib/api';
import { MinecraftText } from '../lib/mc-format';

interface VersionEngineViewProps {
  versions: ProtocolEntry[];
  viaProxy: ViaProxyStatus | null;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

export const VersionEngineView: React.FC<VersionEngineViewProps> = ({ versions, viaProxy, onNotify }) => {
  const [host, setHost] = useState('');
  const [port, setPort] = useState(25565);
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [filterMode, setFilterMode] = useState<'ALL' | 'NATIVE' | 'VIAPROXY'>('ALL');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return versions.filter((v) => {
      if (filterMode !== 'ALL' && v.mode !== filterMode) return false;
      if (q && !v.version.toLowerCase().includes(q) && !String(v.protocol).includes(q)) return false;
      return true;
    });
  }, [versions, filterMode, search]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await api.downloadViaProxy();
      onNotify(
        'success',
        'ViaProxy İndirildi',
        `${res.result.assetName} (${res.result.version}) — ${(res.result.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
      );
    } catch (err) {
      onNotify('error', 'İndirme Hatası', err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  };

  const handlePing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) return;
    setPinging(true);
    setPingResult(null);
    try {
      const res = await api.pingServer(host.trim(), Number(port) || 25565);
      setPingResult(res);
    } catch (err) {
      onNotify('error', 'Ping Hatası', err instanceof Error ? err.message : String(err));
    } finally {
      setPinging(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* ViaProxy Status & Control */}
      <div className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <GitBranch className="w-4 h-4 text-amber-400" />
            <span>Hibrit ViaProxy Köprü Yöneticisi</span>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {viaProxy?.jarExists ? 'ViaProxy Güncelle' : 'ViaProxy.jar İndir'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
          <div className="rounded-lg bg-slate-900/70 border border-slate-400/12 p-3">
            <div className="text-[10px] text-slate-400">JAVA ÇALIŞMA ZAMANI</div>
            <div className={`mt-1 font-semibold ${viaProxy?.javaInstalled ? 'text-emerald-300' : 'text-red-300'}`}>
              {viaProxy?.javaInstalled ? `${viaProxy.javaVersion}` : 'Bulunamadı'}
            </div>
            {viaProxy?.javaWarning && <div className="text-[10px] text-amber-300/90 mt-1 font-sans">{viaProxy.javaWarning}</div>}
          </div>

          <div className="rounded-lg bg-slate-900/70 border border-slate-400/12 p-3">
            <div className="text-[10px] text-slate-400">VIAPROXY.JAR</div>
            <div className={`mt-1 font-semibold ${viaProxy?.jarExists ? 'text-emerald-300' : 'text-amber-300'}`}>
              {viaProxy?.jarExists ? 'Hazır' : 'Eksik'}
            </div>
            <div className="text-[10px] text-slate-500 truncate mt-1">{viaProxy?.jarPath}</div>
          </div>

          <div className="rounded-lg bg-slate-900/70 border border-slate-400/12 p-3">
            <div className="text-[10px] text-slate-400">AKTİF KÖPRÜLER</div>
            <div className="mt-1 text-slate-100 font-semibold tabular">
              {viaProxy?.instances.length ?? 0} süreç
            </div>
            <div className="text-[10px] text-slate-400 mt-1 font-sans">Aynı sunucu+sürüm tek JVM paylaşır.</div>
          </div>
        </div>

        {viaProxy && viaProxy.instances.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {viaProxy.instances.map((inst) => (
              <div
                key={inst.key}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950/70 border border-amber-500/25 text-xs font-mono"
              >
                <div className="flex items-center gap-2">
                  <span className="text-amber-300">127.0.0.1:{inst.localPort}</span>
                  <span className="text-slate-500">→</span>
                  <span className="text-slate-200">
                    {inst.targetHost}:{inst.targetPort} ({inst.targetVersion})
                  </span>
                  <span className="text-[10px] text-slate-400">{inst.activeBots} bot • PID {inst.pid ?? '-'}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.stopViaProxyInstance(inst.key);
                      onNotify('info', 'Köprü Kapatıldı', `${inst.targetHost}:${inst.targetPort} köprüsü durduruldu.`);
                    } catch (err) {
                      onNotify('error', 'Kapatma Hatası', err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/15 border border-red-500/35 text-red-300 text-[11px] cursor-pointer"
                >
                  <Square className="w-3 h-3" /> Kapat
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Standalone Ping & Detect Tool */}
      <div className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <Radar className="w-4 h-4 text-cyan-400" />
          <span>Sunucu Sürüm Algılama Testi (SRV + SLP)</span>
        </div>
        <form onSubmit={handlePing} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="mc.hypixel.net veya IP"
            className="hud-input flex-1 min-w-[200px] px-3 py-2 rounded-lg text-xs font-mono"
          />
          <input
            type="number"
            value={port}
            onChange={(e) => setPort(Number(e.target.value))}
            className="hud-input w-24 px-3 py-2 rounded-lg text-xs font-mono tabular"
          />
          <button
            type="submit"
            disabled={pinging}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium cursor-pointer"
          >
            {pinging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radar className="w-3.5 h-3.5" />}
            Ping'le & Algıla
          </button>
        </form>

        {pingResult && (
          <div className="rounded-lg bg-slate-950/75 border border-cyan-500/30 p-3 space-y-2 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span className="text-slate-100 font-semibold">
                {pingResult.resolvedHost}:{pingResult.resolvedPort}
              </span>
              <span className="text-emerald-300 tabular">{pingResult.latencyMs}ms</span>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300">
                Proto: {pingResult.protocol ?? '?'}
              </span>
              <span
                className={`px-2 py-0.5 rounded border ${
                  pingResult.recommendedMode === 'VIAPROXY'
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                }`}
              >
                {pingResult.recommendedVersion} ({pingResult.recommendedMode})
              </span>
            </div>
            <div className="text-xs bg-black/40 p-2 rounded">
              <MinecraftText text={pingResult.motdRaw || pingResult.motdPlain} />
            </div>
            {pingResult.warnings.map((w, i) => (
              <div key={i} className="text-[11px] text-amber-300 flex items-center gap-1.5 font-sans">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0" /> {w}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Protocol Registry Table */}
      <div className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-100">
            Merkezi PROTOCOL_REGISTRY ({filtered.length} sürüm)
          </div>
          <div className="flex items-center gap-2">
            {(['ALL', 'NATIVE', 'VIAPROXY'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFilterMode(m)}
                className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                  filterMode === m
                    ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Sürüm / 779"
                className="hud-input pl-7 pr-2 py-1 rounded text-[11px] font-mono w-32"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[380px] overflow-y-auto rounded-lg border border-slate-400/12">
          <table className="w-full text-left text-xs font-mono">
            <thead className="sticky top-0 bg-slate-950/95 text-[10px] text-slate-400 uppercase border-b border-slate-400/15">
              <tr>
                <th className="px-3 py-2">Sürüm</th>
                <th className="px-3 py-2">Protokol ID</th>
                <th className="px-3 py-2">Mod</th>
                <th className="px-3 py-2">Aile</th>
                <th className="px-3 py-2">Notlar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {filtered.map((entry) => (
                <tr key={`${entry.version}-${entry.protocol}`} className="hover:bg-slate-800/35">
                  <td className="px-3 py-1.5 text-slate-100 font-semibold">{entry.version}</td>
                  <td className="px-3 py-1.5 text-cyan-300 tabular">{entry.protocol}</td>
                  <td className="px-3 py-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] border ${
                        entry.mode === 'NATIVE'
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                      }`}
                    >
                      {entry.mode}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-slate-400">{entry.family}</td>
                  <td className="px-3 py-1.5 text-slate-400 font-sans text-[11px]">{entry.notes ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
