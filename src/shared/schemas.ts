import { z } from 'zod';

const safeHostSchema = z
  .string()
  .trim()
  .min(1, 'Sunucu adresi boş olamaz')
  .max(255, 'Sunucu adresi çok uzun')
  .regex(/^[a-zA-Z0-9._:\-[\]]+$/, 'Geçersiz sunucu adresi karakterleri');

const safeCommandOrChatSchema = z.string().min(1).max(256);

export const proxyConfigSchema = z.object({
  type: z.enum(['none', 'socks4', 'socks5', 'http']).default('none'),
  host: z.string().trim().max(255).default(''),
  port: z.number().int().min(1).max(65535).default(1080),
  username: z.string().max(128).optional(),
  password: z.string().max(128).optional(),
});

export const antiAfkConfigSchema = z.object({
  enabled: z.boolean().default(true),
  intervalMinMs: z.number().int().min(2000).max(300000).default(12000),
  intervalMaxMs: z.number().int().min(2000).max(600000).default(28000),
  lookAround: z.boolean().default(true),
  jump: z.boolean().default(true),
  sneak: z.boolean().default(false),
  swingArm: z.boolean().default(true),
  smallStep: z.boolean().default(false),
  walk: z.boolean().default(true),
  sprint: z.boolean().default(false),
});

export const autoResponderRuleSchema = z.object({
  id: z.string().min(1).max(64),
  trigger: z.string().min(1).max(128),
  matchMode: z.enum(['contains', 'exact', 'regex']).default('contains'),
  response: z.string().min(1).max(256),
  privateOnly: z.boolean().default(false),
  cooldownMs: z.number().int().min(500).max(300000).default(5000),
  enabled: z.boolean().default(true),
});

export const chatConfigSchema = z.object({
  enabled: z.boolean().default(true),
  minIntervalMs: z.number().int().min(300).max(30000).default(1200),
  autoRepeatEnabled: z.boolean().default(false),
  autoRepeatIntervalMs: z.number().int().min(5000).max(3600000).default(120000),
  autoRepeatMessages: z.array(safeCommandOrChatSchema).max(25).default([]),
  capturePrivateMessages: z.boolean().default(true),
  autoResponders: z.array(autoResponderRuleSchema).max(50).default([]),
});

export const navigationConfigSchema = z.object({
  enabled: z.boolean().default(true),
  avoidLava: z.boolean().default(true),
  avoidFall: z.boolean().default(true),
  unstuckEnabled: z.boolean().default(true),
  home: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      z: z.number().finite(),
      dimension: z.string().max(64).optional(),
    })
    .optional(),
});

export const survivalConfigSchema = z.object({
  autoEatEnabled: z.boolean().default(true),
  autoEatFoodThreshold: z.number().int().min(1).max(20).default(14),
  autoEatHealthThreshold: z.number().int().min(1).max(20).default(14),
  autoArmorEnabled: z.boolean().default(true),
  autoDisconnectEnabled: z.boolean().default(false),
  autoDisconnectHealthThreshold: z.number().int().min(1).max(19).default(5),
  autoDisconnectOnThreatPlayer: z.boolean().default(false),
  threatPlayerWhitelist: z.array(z.string().min(1).max(32)).max(100).default([]),
  autoFishEnabled: z.boolean().default(false),
  autoFleeEnabled: z.boolean().default(false),
  autoRespawnEnabled: z.boolean().default(true),
  autoRespawnDelayMs: z.number().int().min(0).max(15000).default(1500),
});

export const defenseConfigSchema = z.object({
  enabled: z.boolean().default(false),
  maxDistance: z.number().min(1).max(16).default(4.5),
  attackCooldownMs: z.number().int().min(200).max(5000).default(650),
  whitelistPlayers: z.array(z.string().min(1).max(32)).max(100).default([]),
  targetHostileMobs: z.boolean().default(true),
});

export const startupMacroStepSchema = z.object({
  delayMs: z.number().int().min(0).max(120000).default(2500),
  command: safeCommandOrChatSchema,
});

export const botModulesConfigSchema = z.object({
  antiAfk: antiAfkConfigSchema.default(() => antiAfkConfigSchema.parse({})),
  chat: chatConfigSchema.default(() => chatConfigSchema.parse({})),
  navigation: navigationConfigSchema.default(() => navigationConfigSchema.parse({})),
  survival: survivalConfigSchema.default(() => survivalConfigSchema.parse({})),
  defense: defenseConfigSchema.default(() => defenseConfigSchema.parse({})),
  startupMacros: z.array(startupMacroStepSchema).max(20).default([]),
});

export const defaultBotModules = () => botModulesConfigSchema.parse({});

export const createBotSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  username: z
    .string()
    .trim()
    .min(1, 'Kullanıcı adı zorunlu')
    .max(32, 'Kullanıcı adı en fazla 32 karakter')
    .regex(/^[a-zA-Z0-9_.\-@+]+$/, 'Geçersiz kullanıcı adı karakterleri'),
  host: safeHostSchema,
  port: z.number().int().min(1).max(65535).default(25565),
  versionPreference: z.string().trim().min(1).max(32).default('AUTO'),
  authMode: z.enum(['offline', 'microsoft']).default('offline'),
  group: z.string().trim().min(1).max(32).default('Genel'),
  autoReconnect: z.boolean().default(true),
  reconnectBaseMs: z.number().int().min(1000).max(120000).default(5000),
  reconnectMaxMs: z.number().int().min(5000).max(600000).default(120000),
  maxReconnectAttempts: z.number().int().min(0).max(100).default(15),
  resourcePackPolicy: z.enum(['accept', 'reject', 'ignore']).default('accept'),
  chatSigning: z.boolean().default(true),
  proxy: proxyConfigSchema.default({ type: 'none', host: '', port: 1080 }),
  modules: botModulesConfigSchema.default(defaultBotModules),
});

// Partial update schemas use no defaults, so a PATCH never fills missing fields with defaults.
const proxyUpdateSchema = z.object({
  type: z.enum(['none', 'socks4', 'socks5', 'http']).optional(),
  host: z.string().trim().max(255).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  username: z.string().max(128).optional(),
  password: z.string().max(128).optional(),
});

const antiAfkUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  intervalMinMs: z.number().int().min(2000).max(300000).optional(),
  intervalMaxMs: z.number().int().min(2000).max(600000).optional(),
  lookAround: z.boolean().optional(),
  jump: z.boolean().optional(),
  sneak: z.boolean().optional(),
  swingArm: z.boolean().optional(),
  smallStep: z.boolean().optional(),
  walk: z.boolean().optional(),
  sprint: z.boolean().optional(),
});

const chatUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  minIntervalMs: z.number().int().min(300).max(30000).optional(),
  autoRepeatEnabled: z.boolean().optional(),
  autoRepeatIntervalMs: z.number().int().min(5000).max(3600000).optional(),
  autoRepeatMessages: z.array(safeCommandOrChatSchema).max(25).optional(),
  capturePrivateMessages: z.boolean().optional(),
  autoResponders: z.array(autoResponderRuleSchema).max(50).optional(),
});

const navigationUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  avoidLava: z.boolean().optional(),
  avoidFall: z.boolean().optional(),
  unstuckEnabled: z.boolean().optional(),
  home: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      z: z.number().finite(),
      dimension: z.string().max(64).optional(),
    })
    .optional(),
});

const survivalUpdateSchema = z.object({
  autoEatEnabled: z.boolean().optional(),
  autoEatFoodThreshold: z.number().int().min(1).max(20).optional(),
  autoEatHealthThreshold: z.number().int().min(1).max(20).optional(),
  autoArmorEnabled: z.boolean().optional(),
  autoDisconnectEnabled: z.boolean().optional(),
  autoDisconnectHealthThreshold: z.number().int().min(1).max(19).optional(),
  autoDisconnectOnThreatPlayer: z.boolean().optional(),
  threatPlayerWhitelist: z.array(z.string().min(1).max(32)).max(100).optional(),
  autoFishEnabled: z.boolean().optional(),
  autoFleeEnabled: z.boolean().optional(),
  autoRespawnEnabled: z.boolean().optional(),
  autoRespawnDelayMs: z.number().int().min(0).max(15000).optional(),
});

const defenseUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  maxDistance: z.number().min(1).max(16).optional(),
  attackCooldownMs: z.number().int().min(200).max(5000).optional(),
  whitelistPlayers: z.array(z.string().min(1).max(32)).max(100).optional(),
  targetHostileMobs: z.boolean().optional(),
});

const botModulesUpdateSchema = z.object({
  antiAfk: antiAfkUpdateSchema.optional(),
  chat: chatUpdateSchema.optional(),
  navigation: navigationUpdateSchema.optional(),
  survival: survivalUpdateSchema.optional(),
  defense: defenseUpdateSchema.optional(),
  startupMacros: z.array(startupMacroStepSchema).max(20).optional(),
});

export const updateBotSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  username: z
    .string()
    .trim()
    .min(1, 'Kullanıcı adı zorunlu')
    .max(32, 'Kullanıcı adı en fazla 32 karakter')
    .regex(/^[a-zA-Z0-9_.\-@+]+$/, 'Geçersiz kullanıcı adı karakterleri')
    .optional(),
  host: safeHostSchema.optional(),
  port: z.number().int().min(1).max(65535).optional(),
  versionPreference: z.string().trim().min(1).max(32).optional(),
  authMode: z.enum(['offline', 'microsoft']).optional(),
  group: z.string().trim().min(1).max(32).optional(),
  autoReconnect: z.boolean().optional(),
  reconnectBaseMs: z.number().int().min(1000).max(120000).optional(),
  reconnectMaxMs: z.number().int().min(5000).max(600000).optional(),
  maxReconnectAttempts: z.number().int().min(0).max(100).optional(),
  resourcePackPolicy: z.enum(['accept', 'reject', 'ignore']).optional(),
  chatSigning: z.boolean().optional(),
  proxy: proxyUpdateSchema.optional(),
  modules: botModulesUpdateSchema.optional(),
});

export const pingRequestSchema = z.object({
  host: safeHostSchema,
  port: z.number().int().min(1).max(65535).default(25565),
  timeoutMs: z.number().int().min(1000).max(15000).default(6000),
});

export const chatSendSchema = z.object({
  message: safeCommandOrChatSchema,
});

export const swarmActionSchema = z.object({
  action: z.enum(['start', 'stop', 'reconnect', 'chat', 'goto', 'follow', 'stop_move']),
  group: z.string().trim().min(1).max(32).optional(),
  botIds: z.array(z.string().min(1).max(64)).max(200).optional(),
  message: safeCommandOrChatSchema.optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  z: z.number().finite().optional(),
  targetPlayer: z.string().trim().min(1).max(32).optional(),
});

export const navigationCommandSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('goto'),
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
  }),
  z.object({
    mode: z.literal('follow'),
    player: z.string().trim().min(1).max(32),
    range: z.number().min(1).max(16).default(2.5),
  }),
  z.object({
    mode: z.literal('orbit'),
    player: z.string().trim().min(1).max(32),
    radius: z.number().min(1.5).max(16).default(4),
  }),
  z.object({
    mode: z.literal('home'),
  }),
  z.object({
    mode: z.literal('set_home'),
  }),
  z.object({
    mode: z.literal('stop'),
  }),
  z.object({
    mode: z.literal('collect'),
    blockName: z.string().trim().min(1).max(64),
    count: z.number().int().min(1).max(64).default(16),
  }),
  z.object({
    mode: z.literal('deposit'),
    radius: z.number().int().min(2).max(24).default(8),
  }),
]);

export const inventoryActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('equip'), slot: z.number().int().min(0).max(45), destination: z.enum(['hand', 'off-hand', 'head', 'torso', 'legs', 'feet']).default('hand') }),
  z.object({ action: z.literal('drop'), slot: z.number().int().min(0).max(45), all: z.boolean().default(false) }),
  z.object({ action: z.literal('use_hand') }),
  z.object({ action: z.literal('swap_hotbar'), hotbarSlot: z.number().int().min(0).max(8) }),
]);

export const automationRuleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/, 'Geçersiz kural ID').optional(),
  name: z.string().trim().min(1).max(64),
  enabled: z.boolean().default(true),
  trigger: z.discriminatedUnion('type', [
    z.object({ type: z.literal('interval'), intervalMs: z.number().int().min(1000).max(86400000) }),
    z.object({
      type: z.literal('event'),
      event: z.enum(['join', 'death', 'low_health', 'private_message', 'kick', 'error']),
    }),
  ]),
  condition: z
    .object({
      botId: z.string().max(64).optional(),
      group: z.string().max(32).optional(),
      healthBelow: z.number().min(1).max(20).optional(),
      contains: z.string().max(128).optional(),
    })
    .optional(),
  actions: z
    .array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('chat'), target: z.string().min(1).max(64), message: safeCommandOrChatSchema }),
        z.object({ type: z.literal('command'), target: z.string().min(1).max(64), command: safeCommandOrChatSchema }),
        z.object({ type: z.literal('notify'), title: z.string().min(1).max(64), message: z.string().min(1).max(500) }),
        z.object({ type: z.literal('disconnect'), target: z.string().min(1).max(64) }),
        z.object({ type: z.literal('reconnect'), target: z.string().min(1).max(64) }),
      ])
    )
    .min(1)
    .max(10),
  cooldownMs: z.number().int().min(0).max(86400000).default(10000),
});

export const notificationUpdateSchema = z.object({
  discordEnabled: z.boolean().optional(),
  discordWebhookUrl: z.string().max(500).optional(),
  telegramEnabled: z.boolean().optional(),
  telegramBotToken: z.string().max(256).optional(),
  telegramChatId: z.string().max(64).optional(),
  events: z
    .object({
      join: z.boolean(),
      kick: z.boolean(),
      death: z.boolean(),
      lowHealth: z.boolean(),
      error: z.boolean(),
    })
    .optional(),
  rateLimitMs: z.number().int().min(1000).max(300000).optional(),
});

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('send_chat'), botId: z.string().min(1).max(64), message: safeCommandOrChatSchema }),
  z.object({ type: z.literal('subscribe_logs'), source: z.enum(['all', 'chat', 'system', 'protocol', 'viaproxy', 'error']).default('all') }),
]);
