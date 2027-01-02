import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Eye, EyeOff, KeyRound, Loader2, Lock, ShieldAlert } from 'lucide-react';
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
      setError('Lütfen token girin.');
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
      setError(err instanceof Error ? err.message : 'Giriş başarısız. Lütfen tekrar deneyin.');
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
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[560px] h-[560px] rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="absolute -bottom-24 -right-10 w-[440px] h-[440px] rounded-full bg-fuchsia-500/15 blur-3xl" />
        <div className="absolute top-1/3 -left-24 w-[320px] h-[320px] rounded-full bg-purple-500/10 blur-3xl" />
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
        className="relative z-10 w-full max-w-md hud-panel-strong rounded-2xl border border-cyan-400/30 shadow-[0_0_80px_-18px_rgba(34,230,255,0.55),0_0_60px_-24px_rgba(233,53,196,0.55)] overflow-hidden"
      >
        {/* Top accent */}
        <div className="h-1 w-full neon-bar neon-flow bg-gradient-to-r from-cyan-400 via-purple-400 to-fuchsia-400" />

        <div className="p-6 sm:p-7 space-y-5">
          {/* Brand + heading */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500/20 to-fuchsia-500/20 border border-cyan-400/45 flex items-center justify-center shrink-0 shadow-[0_0_22px_-6px_rgba(34,230,255,0.8)]">
                <Bot className="w-5.5 h-5.5 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold tracking-tight leading-none neon-title">
                  HypeMC ULT
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">Panel Girişi • v2.0</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-fuchsia-500/10 border border-fuchsia-400/35 text-fuchsia-300 text-[10px] font-mono shrink-0 shadow-[0_0_16px_-6px_rgba(255,77,216,0.7)]">
              <Lock className="w-3 h-3" />
              KORUMALI
            </span>
          </div>

          <div>
            <h1 className="text-lg font-bold text-slate-100">Panele Giriş</h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Devam etmek için erişim token'ını gir.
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
            <label htmlFor="panel-token-input" className="text-[11px] font-medium text-slate-300">
              Erişim Token'ı
            </label>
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
                placeholder="Tokenı buraya yaz..."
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
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500/35 via-purple-500/30 to-fuchsia-500/35 hover:from-cyan-500/50 hover:via-purple-500/40 hover:to-fuchsia-500/50 border border-cyan-400/50 text-cyan-50 text-xs font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-[0_0_28px_-8px_rgba(34,230,255,0.65),0_0_24px_-10px_rgba(255,77,216,0.6)]"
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


        </div>
      </form>
    </div>
  );
};
