import { useEffect, useRef, useState } from 'react';
import type {
  BotRuntimeSnapshot,
  LogEntry,
  SystemMetrics,
  ViaProxyStatus,
  WsServerMessage,
} from '@shared/types';
import { getStoredPanelToken } from './api';

export interface HudRealtimeState {
  connected: boolean;
  bots: BotRuntimeSnapshot[];
  logs: LogEntry[];
  metrics: SystemMetrics;
  viaProxy: ViaProxyStatus | null;
  registrySummary: { totalVersions: number; nativeCount: number; viaProxyCount: number; updatedAt: string } | null;
}

const EMPTY_METRICS: SystemMetrics = {
  cpuPercent: 0,
  ramUsedMb: 0,
  ramTotalMb: 1,
  ramPercent: 0,
  processRssMb: 0,
  processHeapUsedMb: 0,
  uptimeSec: 0,
  activeBots: 0,
  totalBots: 0,
  avgPingMs: 0,
  queuedStarts: 0,
};

export interface UseHudWebSocketOptions {
  enabled: boolean;
  tokenKey: number;
  onUnauthorized?: () => void;
}

export function useHudWebSocket(
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void,
  options: UseHudWebSocketOptions
) {
  const [state, setState] = useState<HudRealtimeState>({
    connected: false,
    bots: [],
    logs: [],
    metrics: EMPTY_METRICS,
    viaProxy: null,
    registrySummary: null,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const notifyRef = useRef(onNotify);
  notifyRef.current = onNotify;
  const unauthRef = useRef(options.onUnauthorized);
  unauthRef.current = options.onUnauthorized;

  useEffect(() => {
    if (!options.enabled) {
      setState((prev) => ({ ...prev, connected: false }));
      return;
    }

    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getStoredPanelToken();
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws${qs}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!unmounted) {
          setState((prev) => ({ ...prev, connected: true }));
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as WsServerMessage;
          switch (msg.type) {
            case 'snapshot':
              setState({
                connected: true,
                bots: msg.payload.bots,
                logs: msg.payload.recentLogs,
                metrics: msg.payload.metrics,
                viaProxy: msg.payload.viaProxy,
                registrySummary: msg.payload.registrySummary,
              });
              break;
            case 'bot_update':
              setState((prev) => {
                const idx = prev.bots.findIndex((b) => b.id === msg.payload.id);
                const nextBots = [...prev.bots];
                if (idx >= 0) nextBots[idx] = msg.payload;
                else nextBots.push(msg.payload);
                return { ...prev, bots: nextBots };
              });
              break;
            case 'bot_removed':
              setState((prev) => ({
                ...prev,
                bots: prev.bots.filter((b) => b.id !== msg.payload.id),
              }));
              break;
            case 'log':
              setState((prev) => {
                const next = [...prev.logs, msg.payload];
                return { ...prev, logs: next.length > 600 ? next.slice(-600) : next };
              });
              break;
            case 'metrics':
              setState((prev) => ({ ...prev, metrics: msg.payload }));
              break;
            case 'viaproxy':
              setState((prev) => ({ ...prev, viaProxy: msg.payload }));
              break;
            case 'notification':
              notifyRef.current(msg.payload.level, msg.payload.title, msg.payload.message);
              break;
            case 'error':
              notifyRef.current('error', 'WS Hatası', msg.payload.message);
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (unmounted) return;
        setState((prev) => ({ ...prev, connected: false }));
        if (ev.code === 4401) {
          unauthRef.current?.();
          return;
        }
        reconnectTimer.current = window.setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [options.enabled, options.tokenKey]);

  const clearLogs = () => setState((prev) => ({ ...prev, logs: [] }));

  return { ...state, clearLogs };
}
