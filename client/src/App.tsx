import React, { useCallback, useEffect, useState } from 'react';
import type { ProtocolEntry } from '@shared/types';
import { api, setOnUnauthorizedHandler, setStoredPanelToken } from './lib/api';
import { useHudWebSocket } from './lib/ws';
import { AuthGateModal } from './components/AuthGateModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer, type ToastItem } from './components/Toast';
import { TopHudBar } from './components/TopHudBar';
import { Sidebar, type NavTab } from './components/Sidebar';
import { AddBotModal } from './components/AddBotModal';
import { DashboardView } from './views/DashboardView';
import { SwarmView } from './views/SwarmView';
import { LiveControlView } from './views/LiveControlView';
import { ConsoleView } from './views/ConsoleView';
import { InventoryView } from './views/InventoryView';
import { RulesView } from './views/RulesView';
import { VersionEngineView } from './views/VersionEngineView';
import { DiagnosticsView } from './views/DiagnosticsView';

let nextToastId = 1;

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [versions, setVersions] = useState<ProtocolEntry[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tokenKey, setTokenKey] = useState(0);

  const notify = useCallback((level: ToastItem['level'], title: string, message: string) => {
    const id = nextToastId++;
    setToasts((prev) => [...prev.slice(-4), { id, level, title, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const handleUnauthorized = useCallback(() => {
    setAuthRequired(true);
    setAuthenticated(false);
    setAuthError('Oturum doğrulanamadı. Lütfen tekrar giriş yapın.');
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(handleUnauthorized);
    return () => setOnUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  useEffect(() => {
    let cancelled = false;
    api
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        setAuthRequired(status.authRequired);
        setAuthenticated(!status.authRequired || status.authenticated);
        setAuthChecked(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Backend unreachable or restarting; keep app unlocked so UI shows WS status
        setAuthRequired(false);
        setAuthenticated(true);
        setAuthChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [tokenKey]);

  const canConnect = authChecked && (!authRequired || authenticated);

  const ws = useHudWebSocket(notify, {
    enabled: canConnect,
    tokenKey,
    onUnauthorized: handleUnauthorized,
  });

  useEffect(() => {
    if (!canConnect) return;
    api
      .getVersions()
      .then((res) => setVersions(res.entries))
      .catch(() => {
        // handled silently on startup before API ready
      });
  }, [canConnect, tokenKey]);

  const handleAuthenticated = useCallback(() => {
    setAuthError(null);
    setAuthenticated(true);
    setTokenKey((k) => k + 1);
    notify('success', 'Giriş Başarılı', 'API token doğrulandı, canlı bağlantı kuruldu.');
  }, [notify]);

  const handleLogout = useCallback(async () => {
    await api.logoutToken().catch(() => undefined);
    setStoredPanelToken('');
    setAuthenticated(false);
    setAuthError(null);
    setTokenKey((k) => k + 1);
  }, []);

  const handleStartBot = async (id: string) => {
    try {
      await api.startBot(id);
    } catch (err) {
      notify('error', 'Başlatma Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopBot = async (id: string) => {
    try {
      await api.stopBot(id);
    } catch (err) {
      notify('error', 'Durdurma Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleReconnectBot = async (id: string) => {
    try {
      await api.reconnectBot(id);
    } catch (err) {
      notify('error', 'Yeniden Bağlanma Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteBot = async (id: string) => {
    const target = ws.bots.find((b) => b.id === id);
    const label = target ? `${target.profile.name} (${target.profile.host}:${target.profile.port})` : id;
    if (!window.confirm(`Bu bot profili kalıcı olarak silinsin mi?\n${label}`)) return;
    try {
      await api.deleteBot(id);
      if (selectedBotId === id) setSelectedBotId(null);
      notify('info', 'Bot Silindi', 'Profil veritabanından kaldırıldı.');
    } catch (err) {
      notify('error', 'Silme Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleManageBot = (id: string) => {
    setSelectedBotId(id);
    setActiveTab('live');
  };

  const handleStartAll = async () => {
    try {
      const res = await api.swarmAction({ action: 'start' });
      notify('success', 'Swarm Başlatma', `${res.affected} bot kademeli kuyruğa eklendi.`);
    } catch (err) {
      notify('error', 'Başlatma Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopAll = async () => {
    try {
      const res = await api.swarmAction({ action: 'stop' });
      notify('info', 'Tüm Botlar Durduruldu', `${res.affected} bot durduruldu.`);
    } catch (err) {
      notify('error', 'Durdurma Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleKillSwitch = async () => {
    try {
      await api.killSwitch();
    } catch (err) {
      notify('error', 'Kill Switch Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-screen w-full flex overflow-hidden text-slate-100">
      <Sidebar
        activeTab={activeTab}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onSelect={setActiveTab}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopHudBar
          connected={ws.connected}
          authRequired={authRequired}
          metrics={ws.metrics}
          viaProxy={ws.viaProxy}
          onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
          onOpenAddBot={() => setAddModalOpen(true)}
          onStartAll={handleStartAll}
          onStopAll={handleStopAll}
          onKillSwitch={handleKillSwitch}
          onLogout={handleLogout}
        />

        <main className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5">
          <ErrorBoundary label={activeTab}>
            {activeTab === 'dashboard' && (
              <DashboardView
                bots={ws.bots}
                metrics={ws.metrics}
                viaProxy={ws.viaProxy}
                recentLogs={ws.logs}
                registrySummary={ws.registrySummary}
                onAddBot={() => setAddModalOpen(true)}
                onSelectBot={handleManageBot}
                onStartBot={handleStartBot}
                onStopBot={handleStopBot}
                onReconnectBot={handleReconnectBot}
                onDeleteBot={handleDeleteBot}
                onOpenVersions={() => setActiveTab('versions')}
              />
            )}
            {activeTab === 'swarm' && (
              <SwarmView
                bots={ws.bots}
                onSelectBot={handleManageBot}
                onStartBot={handleStartBot}
                onStopBot={handleStopBot}
                onReconnectBot={handleReconnectBot}
                onDeleteBot={handleDeleteBot}
                onNotify={notify}
              />
            )}
            {activeTab === 'live' && (
              <LiveControlView
                bots={ws.bots}
                selectedBotId={selectedBotId}
                onSelectBot={setSelectedBotId}
                onNotify={notify}
              />
            )}
            {activeTab === 'console' && (
              <ConsoleView bots={ws.bots} logs={ws.logs} onClearLogs={ws.clearLogs} onNotify={notify} />
            )}
            {activeTab === 'inventory' && (
              <InventoryView
                bots={ws.bots}
                selectedBotId={selectedBotId}
                onSelectBot={setSelectedBotId}
                onNotify={notify}
              />
            )}
            {activeTab === 'rules' && <RulesView onNotify={notify} />}
            {activeTab === 'versions' && (
              <VersionEngineView versions={versions} viaProxy={ws.viaProxy} onNotify={notify} />
            )}
            {activeTab === 'diagnostics' && (
              <DiagnosticsView onNotify={notify} onTokenChanged={() => setTokenKey((k) => k + 1)} />
            )}
          </ErrorBoundary>
        </main>
      </div>

      <AddBotModal
        open={addModalOpen}
        versions={versions}
        onClose={() => setAddModalOpen(false)}
        onCreated={() => undefined}
        onNotify={notify}
      />

      <AuthGateModal
        open={authChecked && authRequired && !authenticated}
        initialError={authError}
        onAuthenticated={handleAuthenticated}
      />

      <ToastContainer items={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
export default App;
