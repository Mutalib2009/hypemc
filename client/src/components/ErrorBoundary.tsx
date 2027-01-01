import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode; label?: string }, State> {
  constructor(props: { children: React.ReactNode; label?: string }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Beklenmeyen arayüz hatası' };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="hud-panel rounded-xl p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[180px]">
          <AlertTriangle className="w-8 h-8 text-red-400" />
          <div className="text-sm font-semibold text-slate-100">
            {this.props.label ? `${this.props.label} bileşeni` : 'Bileşen'} geçici olarak durduruldu
          </div>
          <p className="text-xs font-mono text-red-300/90 max-w-md break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Yeniden Dene
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
