import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, KeyRound, RefreshCw, XCircle } from 'lucide-react';
import type { DoctorReport, LogEntry } from '@shared/types';
import { api, getStoredPanelToken, setStoredPanelToken } from '../lib/api';

interface DiagnosticsViewProps {
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
  onTokenChanged?: () => void;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({ onNotify, onTokenChanged }) => {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [events, setEvents] = useState<LogEntry[]>([]);
  const [token, setToken] = useState(getStoredPanelToken());
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [doc, logsRes] = await Promise.all([api.getDoctor(), api.getLogs({ persisted: true, limit: 150 })]);
      setReport(doc);
      setEvents(logsRes.logs);
    } catch (err) {
      onNotify('error', 'Teşhis Hatası', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Activity className="w-4 h-4 text-emerald-400" />
            <span>Sistem Sağlık Kontrolü (Doctor)</span>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
          </button>
        </div>

        {report && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {report.checks.map((c) => (
              <div
                key={c.id}
                className={`rounded-lg p-3 border text-xs ${
                  c.status === 'ok'
                    ? 'bg-emerald-500/8 border-emerald-500/25'
                    : c.status === 'warn'
                    ? 'bg-amber-500/8 border-amber-500/30'
                    : 'bg-red-500/10 border-red-500/35'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-slate-100">
                  {c.status === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : c.status === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-400" />
                  )}
                  <span>{c.label}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-300 mt-1 break-all">{c.detail}</div>
                {c.remediation && <div className="text-[11px] text-amber-200/90 mt-1">↳ {c.remediation}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* API Token Config (for non-loopback setups) */}
      <div className="hud-panel rounded-xl p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <KeyRound className="w-4 h-4 text-cyan-400" />
          <span>Panel API Token (Dış ağ erişimi kullanılıyorsa)</span>
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Opsiyonel PANEL_TOKEN değeri..."
            className="hud-input flex-1 px-3 py-2 rounded-lg text-xs font-mono"
          />
          <button
            type="button"
            onClick={async () => {
              const trimmed = token.trim();
              if (!trimmed) {
                await api.logoutToken().catch(() => undefined);
                setStoredPanelToken('');
                onNotify('info', 'Token Temizlendi', 'Kaydedilen API token kaldırıldı.');
                onTokenChanged?.();
                return;
              }
              try {
                await api.verifyToken(trimmed);
                setStoredPanelToken(trimmed);
                onNotify('success', 'Token Doğrulandı', 'Yeni istekler ve WebSocket bu token ile bağlanacak.');
                onTokenChanged?.();
                void load();
              } catch (err) {
                onNotify('error', 'Geçersiz Token', err instanceof Error ? err.message : String(err));
              }
            }}
            className="px-4 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium cursor-pointer"
          >
            Doğrula & Kaydet
          </button>
        </div>
      </div>

      {/* Persisted SQLite Event History */}
      <div className="hud-panel rounded-xl p-4 space-y-2">
        <div className="text-xs font-semibold text-slate-100">Kalıcı Olay Geçmişi (SQLite)</div>
        <div className="max-h-72 overflow-y-auto font-mono text-[11px] space-y-1">
          {events.length === 0 ? (
            <div className="text-slate-500 py-6 text-center">Kayıtlı olay yok.</div>
          ) : (
            events
              .slice()
              .reverse()
              .map((ev) => (
                <div key={ev.id} className="flex items-start gap-2 border-b border-slate-400/5 pb-1">
                  <span className="text-slate-500 tabular shrink-0">
                    {new Date(ev.timestamp).toLocaleString('tr-TR')}
                  </span>
                  <span className="text-cyan-400 uppercase text-[10px] w-16 shrink-0">[{ev.source}]</span>
                  <span className="text-slate-200 break-words">{ev.message}</span>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};
