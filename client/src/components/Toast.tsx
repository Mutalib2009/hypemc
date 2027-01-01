import React from 'react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';

export interface ToastItem {
  id: number;
  level: 'info' | 'success' | 'warn' | 'error';
  title: string;
  message: string;
}

export const ToastContainer: React.FC<{ items: ToastItem[]; onDismiss: (id: number) => void }> = ({
  items,
  onDismiss,
}) => {
  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none">
      {items.map((t) => {
        const icon =
          t.level === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : t.level === 'warn' ? (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          ) : t.level === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          );

        const accent =
          t.level === 'success'
            ? 'border-emerald-500/35'
            : t.level === 'warn'
            ? 'border-amber-500/35'
            : t.level === 'error'
            ? 'border-red-500/40'
            : 'border-cyan-500/35';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto hud-panel-strong rounded-lg px-3.5 py-2.5 flex items-start gap-2.5 shadow-2xl border ${accent}`}
          >
            {icon}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-slate-100">{t.title}</div>
              <div className="text-[11px] text-slate-300 mt-0.5 break-words">{t.message}</div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Bildirimi kapat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
