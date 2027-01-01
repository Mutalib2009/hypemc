import type {
  AutomationRule,
  BotRuntimeSnapshot,
  DoctorReport,
  LogEntry,
  NotificationSettings,
  PingResult,
  ProtocolEntry,
  StateSnapshot,
  ViaProxyStatus,
} from '@shared/types';

const TOKEN_STORAGE_KEY = 'hypemc_panel_token';

export class ApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;
export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredPanelToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredPanelToken(token: string): void {
  try {
    if (token.trim()) localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  opts: { skipUnauthorizedHook?: boolean } = {}
): Promise<T> {
  const token = getStoredPanelToken();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let json: unknown = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { error: text };
    }
  }
  if (!res.ok) {
    if (res.status === 401 && !opts.skipUnauthorizedHook) {
      unauthorizedHandler?.();
    }
    const errMsg = (json as { error?: string })?.error ?? `HTTP ${res.status} ${res.statusText}`;
    throw new ApiError(errMsg, res.status);
  }
  return json as T;
}

export const api = {
  health: () =>
    request<{ ok: boolean; authRequired: boolean; authenticated: boolean; version: string }>('/api/health', {}, { skipUnauthorizedHook: true }),
  getAuthStatus: () =>
    request<{ authRequired: boolean; authenticated: boolean }>('/api/auth/status', {}, { skipUnauthorizedHook: true }),
  verifyToken: (token: string) =>
    request<{ ok: boolean; authRequired: boolean; authenticated: boolean }>(
      '/api/auth/verify',
      { method: 'POST', body: JSON.stringify({ token }) },
      { skipUnauthorizedHook: true }
    ),
  logoutToken: () =>
    request<{ ok: boolean; authRequired: boolean; authenticated: boolean }>(
      '/api/auth/logout',
      { method: 'POST' },
      { skipUnauthorizedHook: true }
    ),
  getState: () => request<StateSnapshot>('/api/state'),
  getVersions: () =>
    request<{
      summary: { totalVersions: number; nativeCount: number; viaProxyCount: number; updatedAt: string };
      defaultViaProxyClientVersion: string;
      recommendedStableNativeVersions: string[];
      entries: ProtocolEntry[];
    }>('/api/versions'),
  pingServer: (host: string, port: number) =>
    request<PingResult>('/api/server/ping', {
      method: 'POST',
      body: JSON.stringify({ host, port }),
    }),
  getServerCache: () => request<{ servers: PingResult[] }>('/api/server/cache'),
  getViaProxyStatus: () => request<ViaProxyStatus>('/api/viaproxy/status'),
  downloadViaProxy: () =>
    request<{ ok: boolean; status: ViaProxyStatus; result: { version: string; assetName: string; sizeBytes: number } }>(
      '/api/viaproxy/download',
      { method: 'POST' }
    ),
  stopViaProxyInstance: (key: string) =>
    request<{ ok: boolean; status: ViaProxyStatus }>('/api/viaproxy/instances/stop', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  getDoctor: () => request<DoctorReport>('/api/doctor'),

  createBot: (payload: Record<string, unknown>) =>
    request<BotRuntimeSnapshot>('/api/bots', { method: 'POST', body: JSON.stringify(payload) }),
  updateBot: (id: string, payload: Record<string, unknown>) =>
    request<BotRuntimeSnapshot>(`/api/bots/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteBot: (id: string) => request<{ ok: boolean }>(`/api/bots/${id}`, { method: 'DELETE' }),
  startBot: (id: string) => request<{ ok: boolean }>(`/api/bots/${id}/start`, { method: 'POST' }),
  stopBot: (id: string) => request<{ ok: boolean }>(`/api/bots/${id}/stop`, { method: 'POST' }),
  reconnectBot: (id: string) => request<{ ok: boolean }>(`/api/bots/${id}/reconnect`, { method: 'POST' }),
  sendChat: (id: string, message: string) =>
    request<{ ok: boolean }>(`/api/bots/${id}/chat`, { method: 'POST', body: JSON.stringify({ message }) }),
  sendNavigation: (id: string, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/bots/${id}/navigation`, { method: 'POST', body: JSON.stringify(payload) }),
  inventoryAction: (id: string, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/bots/${id}/inventory`, { method: 'POST', body: JSON.stringify(payload) }),

  swarmAction: (payload: Record<string, unknown>) =>
    request<{ ok: boolean; affected: number }>('/api/swarm', { method: 'POST', body: JSON.stringify(payload) }),
  killSwitch: () => request<{ ok: boolean; stopped: number }>('/api/kill-switch', { method: 'POST' }),

  getLogs: (params: { source?: string; botId?: string; limit?: number; persisted?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.source) qs.set('source', params.source);
    if (params.botId) qs.set('botId', params.botId);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.persisted) qs.set('persisted', '1');
    return request<{ logs: LogEntry[] }>(`/api/logs?${qs.toString()}`);
  },

  getRules: () => request<{ rules: AutomationRule[] }>('/api/rules'),
  saveRule: (payload: Record<string, unknown>) =>
    request<AutomationRule>('/api/rules', { method: 'POST', body: JSON.stringify(payload) }),
  deleteRule: (id: string) => request<{ ok: boolean }>(`/api/rules/${id}`, { method: 'DELETE' }),

  getNotifications: () => request<NotificationSettings>('/api/settings/notifications'),
  updateNotifications: (payload: Record<string, unknown>) =>
    request<NotificationSettings>('/api/settings/notifications', { method: 'PUT', body: JSON.stringify(payload) }),
  testNotifications: () => request<{ ok: boolean }>('/api/settings/notifications/test', { method: 'POST' }),
};
