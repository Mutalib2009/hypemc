import React from 'react';
import {
  Activity,
  Backpack,
  Bot,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  GitBranch,
  LayoutDashboard,
  Terminal,
  Workflow,
  X,
} from 'lucide-react';

export type NavTab =
  | 'dashboard'
  | 'swarm'
  | 'live'
  | 'console'
  | 'inventory'
  | 'rules'
  | 'versions'
  | 'diagnostics';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Genel Bakış', icon: LayoutDashboard },
  { id: 'swarm', label: 'Botlar (Swarm)', icon: Bot },
  { id: 'live', label: 'Canlı Kontrol & Radar', icon: Crosshair },
  { id: 'console', label: 'Konsol & Sohbet', icon: Terminal },
  { id: 'inventory', label: 'Envanter', icon: Backpack },
  { id: 'rules', label: 'Makrolar & Zamanlayıcı', icon: Workflow },
  { id: 'versions', label: 'Sürüm Motoru & ViaProxy', icon: GitBranch },
  { id: 'diagnostics', label: 'Teşhis & Loglar', icon: Activity },
];

interface SidebarProps {
  activeTab: NavTab;
  collapsed: boolean;
  mobileOpen: boolean;
  onSelect: (tab: NavTab) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  collapsed,
  mobileOpen,
  onSelect,
  onToggleCollapse,
  onCloseMobile,
}) => {
  const renderNav = (compact: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-slate-400/15">
        {!compact && (
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500/25 to-fuchsia-500/25 border border-cyan-400/50 flex items-center justify-center shrink-0 shadow-[0_0_16px_-5px_rgba(34,230,255,0.85)]">
              <Bot className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight leading-none neon-title">
                HypeMC ULT
              </div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">v2.0 • 1.0–26.4.1</div>
            </div>
          </div>
        )}
        {compact && (
          <div className="mx-auto w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/25 to-fuchsia-500/25 border border-cyan-400/50 flex items-center justify-center shadow-[0_0_16px_-5px_rgba(34,230,255,0.85)]">
            <Bot className="w-4 h-4 text-cyan-300" />
          </div>
        )}
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
          aria-label="Menüyü kapat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              title={compact ? item.label : undefined}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-cyan-500/20 via-purple-500/10 to-fuchsia-500/15 text-cyan-100 border border-cyan-400/45 shadow-[0_0_18px_-8px_rgba(34,230,255,0.9)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 hover:border-cyan-400/20 border border-transparent'
              } ${compact ? 'justify-center' : ''}`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-300 drop-shadow-[0_0_6px_rgba(34,230,255,0.9)]' : 'text-slate-400'}`} />
              {!compact && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Collapse button (desktop) */}
      <div className="hidden lg:flex p-2 border-t border-slate-400/15">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-mono text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition cursor-pointer"
        >
          {compact ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-4 h-4" /><span>Daralt</span></>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`hidden lg:flex flex-col hud-panel-strong border-r border-cyan-400/20 shrink-0 transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        {renderNav(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onCloseMobile} />
          <aside className="relative z-50 w-64 max-w-[80vw] hud-panel-strong border-r border-slate-400/20 h-full">
            {renderNav(false)}
          </aside>
        </div>
      )}
    </>
  );
};
