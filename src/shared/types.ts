export type ConnectionMode = 'NATIVE' | 'VIAPROXY';
export type VersionPreference = 'AUTO' | string;
export type AuthMode = 'offline' | 'microsoft';
export type LogSource = 'chat' | 'system' | 'protocol' | 'viaproxy' | 'error';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type ProxyType = 'none' | 'socks4' | 'socks5' | 'http';
export type ResourcePackPolicy = 'accept' | 'reject' | 'ignore';

export type BotFSMState =
  | 'DISCONNECTED'
  | 'RESOLVING'
  | 'PINGING'
  | 'BRIDGING'
  | 'CONNECTING'
  | 'LOGGING_IN'
  | 'SPAWNING'
  | 'ACTIVE'
  | 'RECONNECTING'
  | 'STOPPED'
  | 'ERROR';

export interface ProtocolEntry {
  version: string;
  protocol: number;
  mode: ConnectionMode;
  family: string;
  releaseDate?: string;
  dataVersion?: number;
  notes?: string;
  requiresJava25?: boolean;
  legacy?: boolean;
  aliases?: string[];
}

export interface ProtocolRegistryFile {
  schemaVersion: number;
  updatedAt: string;
  defaultViaProxyClientVersion: string;
  recommendedStableNativeVersions: string[];
  entries: ProtocolEntry[];
}

export interface PingResult {
  inputHost: string;
  inputPort: number;
  resolvedHost: string;
  resolvedPort: number;
  srvUsed: boolean;
  latencyMs: number;
  protocol: number | null;
  versionName: string;
  motdRaw: string;
  motdPlain: string;
  playersOnline: number | null;
  playersMax: number | null;
  favicon?: string;
  legacyPing: boolean;
  detectedVersion: string | null;
  recommendedVersion: string;
  recommendedMode: ConnectionMode;
  versionRangeDetected: boolean;
  candidateVersions: string[];
  warnings: string[];
  timestamp: number;
}

export interface ProxyConfig {
  type: ProxyType;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface AntiAfkConfig {
  enabled: boolean;
  intervalMinMs: number;
  intervalMaxMs: number;
  lookAround: boolean;
  jump: boolean;
  sneak: boolean;
  swingArm: boolean;
  smallStep: boolean;
  walk: boolean;
  sprint: boolean;
}

export interface AutoResponderRule {
  id: string;
  trigger: string;
  matchMode: 'contains' | 'exact' | 'regex';
  response: string;
  privateOnly: boolean;
  cooldownMs: number;
  enabled: boolean;
}

export interface ChatConfig {
  enabled: boolean;
  minIntervalMs: number;
  autoRepeatEnabled: boolean;
  autoRepeatIntervalMs: number;
  autoRepeatMessages: string[];
  capturePrivateMessages: boolean;
  autoResponders: AutoResponderRule[];
}

export interface NavigationConfig {
  enabled: boolean;
  avoidLava: boolean;
  avoidFall: boolean;
  unstuckEnabled: boolean;
  home?: { x: number; y: number; z: number; dimension?: string };
}

export interface SurvivalConfig {
  autoEatEnabled: boolean;
  autoEatFoodThreshold: number;
  autoEatHealthThreshold: number;
  autoArmorEnabled: boolean;
  autoDisconnectEnabled: boolean;
  autoDisconnectHealthThreshold: number;
  autoDisconnectOnThreatPlayer: boolean;
  threatPlayerWhitelist: string[];
  autoFishEnabled: boolean;
  autoFleeEnabled: boolean;
  autoRespawnEnabled: boolean;
  autoRespawnDelayMs: number;
}

export interface DefenseConfig {
  enabled: boolean;
  maxDistance: number;
  attackCooldownMs: number;
  whitelistPlayers: string[];
  targetHostileMobs: boolean;
}

export interface StartupMacroStep {
  delayMs: number;
  command: string;
}

export interface BotModulesConfig {
  antiAfk: AntiAfkConfig;
  chat: ChatConfig;
  navigation: NavigationConfig;
  survival: SurvivalConfig;
  defense: DefenseConfig;
  startupMacros: StartupMacroStep[];
}

export interface BotProfile {
  id: string;
  name: string;
  username: string;
  host: string;
  port: number;
  versionPreference: VersionPreference;
  authMode: AuthMode;
  group: string;
  autoReconnect: boolean;
  reconnectBaseMs: number;
  reconnectMaxMs: number;
  maxReconnectAttempts: number;
  resourcePackPolicy: ResourcePackPolicy;
  chatSigning: boolean;
  proxy: ProxyConfig;
  modules: BotModulesConfig;
  createdAt: number;
  updatedAt: number;
}

export interface PluginStatus {
  name: string;
  loaded: boolean;
  degraded: boolean;
  reason?: string;
}

export interface InventoryItemSnapshot {
  slot: number;
  name: string;
  displayName: string;
  count: number;
  durability?: number;
  maxDurability?: number;
  enchants?: string[];
}

export interface RadarEntitySnapshot {
  id: number;
  kind: 'player' | 'hostile' | 'passive' | 'object';
  name: string;
  x: number;
  y: number;
  z: number;
  distance: number;
  health?: number;
}

export interface MicrosoftDeviceCode {
  userCode: string;
  verificationUri: string;
  message: string;
  expiresAt: number;
}

export interface BotRuntimeSnapshot {
  id: string;
  profile: BotProfile;
  state: BotFSMState;
  detectedVersion: string | null;
  activeVersion: string | null;
  activeProtocol: number | null;
  connectionMode: ConnectionMode | null;
  viaProxyPort: number | null;
  health: number;
  maxHealth: number;
  food: number;
  saturation: number;
  xpLevel: number;
  xpProgress: number;
  pingMs: number;
  dimension: string;
  position: { x: number; y: number; z: number } | null;
  yaw: number;
  pitch: number;
  isMoving: boolean;
  isEating: boolean;
  isFishing: boolean;
  lastError: string | null;
  lastKickReason: string | null;
  kickClassification: 'temporary' | 'permanent' | 'protocol' | null;
  reconnectAttempt: number;
  fallbackAttempt: number;
  connectedAt: number | null;
  uptimeSec: number;
  pluginStatus: PluginStatus[];
  inventory: InventoryItemSnapshot[];
  radar: RadarEntitySnapshot[];
  deviceCode: MicrosoftDeviceCode | null;
  activeTask: string | null;
}

export interface LogEntry {
  id: number;
  timestamp: number;
  level: LogLevel;
  source: LogSource;
  botId?: string;
  botName?: string;
  message: string;
  raw?: string;
}

export interface ViaProxyInstanceInfo {
  key: string;
  targetHost: string;
  targetPort: number;
  targetVersion: string;
  clientVersion: string;
  localPort: number;
  pid: number | null;
  status: 'starting' | 'ready' | 'stopping' | 'stopped' | 'error';
  activeBots: number;
  startedAt: number;
  lastError: string | null;
}

export interface ViaProxyStatus {
  available: boolean;
  jarExists: boolean;
  jarPath: string;
  javaInstalled: boolean;
  javaVersion: string | null;
  javaMajor: number | null;
  javaWarning: string | null;
  overallStatus: 'ready' | 'running' | 'stopped' | 'missing';
  instances: ViaProxyInstanceInfo[];
}

export interface SystemMetrics {
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramPercent: number;
  processRssMb: number;
  processHeapUsedMb: number;
  uptimeSec: number;
  activeBots: number;
  totalBots: number;
  avgPingMs: number;
  queuedStarts: number;
}

export type RuleTrigger =
  | { type: 'interval'; intervalMs: number }
  | { type: 'event'; event: 'join' | 'death' | 'low_health' | 'private_message' | 'kick' | 'error' };

export type RuleAction =
  | { type: 'chat'; target: string; message: string }
  | { type: 'command'; target: string; command: string }
  | { type: 'notify'; title: string; message: string }
  | { type: 'disconnect'; target: string }
  | { type: 'reconnect'; target: string };

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  condition?: {
    botId?: string;
    group?: string;
    healthBelow?: number;
    contains?: string;
  };
  actions: RuleAction[];
  cooldownMs: number;
  lastTriggeredAt: number | null;
  createdAt: number;
}

export interface NotificationSettings {
  discordEnabled: boolean;
  discordWebhookUrlConfigured: boolean;
  telegramEnabled: boolean;
  telegramBotTokenConfigured: boolean;
  telegramChatId: string;
  events: {
    join: boolean;
    kick: boolean;
    death: boolean;
    lowHealth: boolean;
    error: boolean;
  };
  rateLimitMs: number;
}

export interface DoctorCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
  remediation?: string;
}

export interface DoctorReport {
  timestamp: number;
  healthy: boolean;
  nodeVersion: string;
  platform: string;
  java: {
    found: boolean;
    rawVersion: string | null;
    major: number | null;
    meetsModernRequirement: boolean;
  };
  viaproxy: {
    jarFound: boolean;
    jarPath: string;
    sizeBytes: number | null;
  };
  database: {
    ok: boolean;
    path: string;
  };
  security: {
    host: string;
    panelTokenEnabled: boolean;
    exposedWithoutToken: boolean;
  };
  checks: DoctorCheck[];
}

export interface StateSnapshot {
  bots: BotRuntimeSnapshot[];
  viaProxy: ViaProxyStatus;
  metrics: SystemMetrics;
  recentLogs: LogEntry[];
  registrySummary: {
    totalVersions: number;
    nativeCount: number;
    viaProxyCount: number;
    updatedAt: string;
  };
}

export type WsServerMessage =
  | { type: 'snapshot'; payload: StateSnapshot }
  | { type: 'bot_update'; payload: BotRuntimeSnapshot }
  | { type: 'bot_removed'; payload: { id: string } }
  | { type: 'log'; payload: LogEntry }
  | { type: 'metrics'; payload: SystemMetrics }
  | { type: 'viaproxy'; payload: ViaProxyStatus }
  | { type: 'notification'; payload: { level: 'info' | 'warn' | 'error' | 'success'; title: string; message: string } }
  | { type: 'error'; payload: { message: string } };
