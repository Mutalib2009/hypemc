import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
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

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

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
      setError(
        err instanceof Error
          ? err.message
          : 'Yetkisiz erişim: geçerli API token gerekli.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05080F]/90 backdrop-blur-md">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md hud-panel-strong rounded-2xl border border-cyan-500/30 shadow-2xl p-6 space-y-5"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-100">Panel API Token Girişi</h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Bu sunucuda <code className="font-mono text-cyan-300">PANEL_TOKEN</code> koruması etkin. Devam etmek için
              <code className="font-mono text-slate-200 mx-1">.env</code> dosyasındaki token değerini girin.
            </p>
          </div>
        </div>

        {(error || initialError) && (
          <div className="rounded-xl p-3 border border-red-500/35 bg-red-500/10 text-xs text-red-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error ?? initialError}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="panel-token-input" className="block text-[11px] font-medium text-slate-300">
            PANEL_TOKEN
          </label>
          <div className="relative">
            <input
              id="panel-token-input"
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                if (error) setError(null);
              }}
              placeholder="API token değerinizi yapıştırın..."
              autoFocus
              className="hud-input w-full pl-3 pr-10 py-2.5 rounded-lg text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label={showToken ? 'Tokenı gizle' : 'Tokenı göster'}
            >
              {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !token.trim()}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/45 text-cyan-100 text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          Doğrula ve Panele Gir
        </button>

        <div className="rounded-lg bg-slate-900/75 border border-slate-400/12 p-3 text-[11px] text-slate-400 leading-relaxed">
          Yalnızca yerel bilgisayarda (<code className="font-mono text-slate-300">HOST=127.0.0.1</code>) şifresiz
          kullanmak için <code className="font-mono text-slate-300">.env</code> dosyasında{' '}
          <code className="font-mono text-slate-300">PANEL_TOKEN=</code> alanını boş bırakıp sunucuyu yeniden
          başlatabilirsiniz.
        </div>
      </form>
    </div>
  );
};
