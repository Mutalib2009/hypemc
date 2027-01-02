import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { api, setStoredPanelToken } from '../lib/api';

interface AuthGateModalProps {
  open: boolean;
  initialError?: string | null;
  onAuthenticated: () => void;
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({ open, initialError, onAuthenticated }) => {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 50);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = token.trim();
    if (!cleaned) {
      setError('Lütfen PANEL_TOKEN değerini girin.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.verifyToken(cleaned);
      setStoredPanelToken(cleaned);
      setToken('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Yetkisiz erişim: geçerli API token gerekli.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 bg-[#05080F]/95 backdrop-blur-xl">
      {/* Ambient background glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[560px] h-[560px] rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 w-[420px] h-[420px] rounded-full bg-emerald-500/[0.07] blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.18]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.12) 1px, transparent 1px)',
            backgroundSize: '46px 46px',
            maskImage: 'radial-gradient(ellipse at center, black 25%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 25%, transparent 75%)',
          }}
        />
      </div>

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md hud-panel-strong rounded-2xl border border-cyan-400/25 shadow-[0_0_70px_-20px_rgba(6,182,212,0.55)] overflow-hidden"
      >
        {/* Top accent */}
        <div className="h-1 w-full bg-gradient-to-r from-cyan-500 via-emerald-400 to-cyan-500" />

        <div className="p-6 sm:p-7 space-y-5">
          {/* Brand + heading */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center shrink-0 shadow-inner shadow-cyan-500/10">
                <Bot className="w-5.5 h-5.5 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold tracking-tight text-slate-100 leading-none">
                  HypeMC <span className="text-cyan-400">ULT</span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">Panel Girişi • v2.0</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono shrink-0">
              <Lock className="w-3 h-3" />
              KORUMALI
            </span>
          </div>

          <div>
            <h1 className="text-lg font-bold text-slate-100">API Token ile Giriş</h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Bu sunucuda <code className="font-mono text-cyan-300">PANEL_TOKEN</code> koruması etkin. Panele erişmek için
              token değerini girin.
            </p>
          </div>

          {(error || initialError) && (
            <div
              key={error ?? initialError ?? 'err'}
              role="alert"
              className="animate-shake rounded-xl p-3 border border-red-500/35 bg-red-500/10 text-xs text-red-200 flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error ?? initialError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="panel-token-input" className="text-[11px] font-medium text-slate-300">
                PANEL_TOKEN
              </label>
              <span className="text-[10px] font-mono text-slate-500">Bearer / Çerez</span>
            </div>
            <div className="relative group">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-3 group-focus-within:text-cyan-300 transition-colors" />
              <input
                ref={inputRef}
                id="panel-token-input"
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Token değerini yapıştırın..."
                autoComplete="current-password"
                spellCheck={false}
                disabled={submitting}
                className="hud-input w-full pl-9 pr-11 py-2.5 rounded-xl text-xs font-mono disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2.5 top-2.5 p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition cursor-pointer"
                aria-label={showToken ? 'Tokenı gizle' : 'Tokenı göster'}
                title={showToken ? 'Gizle' : 'Göster'}
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !token.trim()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500/30 to-emerald-500/25 hover:from-cyan-500/40 hover:to-emerald-500/35 border border-cyan-400/45 text-cyan-50 text-xs font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-lg shadow-cyan-950/30"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Doğrulanıyor...
              </>
            ) : (
              <>
                Doğrula ve Panele Gir
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="rounded-xl bg-slate-950/60 border border-slate-400/12 p-3.5 space-y-2.5 text-[11px]">
            <div className="flex items-start gap-2.5">
              <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
              <div className="text-slate-400 leading-relaxed">
                Token, sunucudaki <code className="font-mono text-slate-200">.env</code> dosyasında{' '}
                <code className="font-mono text-cyan-300">PANEL_TOKEN=</code> satırındadır.
              </div>
            </div>
            <div className="h-px bg-slate-400/10" />
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-slate-400 leading-relaxed">
                Sadece kendi bilgisayarında (<code className="font-mono text-slate-200">HOST=127.0.0.1</code>) şifresiz
                kullanmak için <code className="font-mono text-slate-200">PANEL_TOKEN</code> alanını boş bırakıp sunucuyu
                yeniden başlat.
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1">
            <span>Token bu tarayıcıda saklanır</span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse-soft" />
              HTTPS / Yerel Loopback
            </span>
          </div>
        </div>
      </form>
    </div>
  );
};
