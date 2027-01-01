import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isLoopbackHost } from '../core/doctor.js';

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
    }
  } catch {
    // ignore malformed .env and let Zod report any invalid values
  }
}

const envSchema = z.object({
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PANEL_TOKEN: z.string().default(''),
  ALLOWED_ORIGINS: z.string().default('http://127.0.0.1:5173,http://localhost:5173'),
  DATA_DIR: z.string().default('./data'),
  LOG_BUFFER_SIZE: z.coerce.number().int().min(100).max(10000).default(1000),
  SWARM_STAGGER_MIN_MS: z.coerce.number().int().min(0).max(30000).default(3000),
  SWARM_STAGGER_MAX_MS: z.coerce.number().int().min(0).max(60000).default(5000),
  MAX_FALLBACK_ATTEMPTS: z.coerce.number().int().min(1).max(3).default(3),
  VIAPROXY_JAR_PATH: z.string().default('./data/viaproxy/ViaProxy.jar'),
  VIAPROXY_JAVA_PATH: z.string().default('java'),
  VIAPROXY_WORK_DIR: z.string().default('./data/viaproxy'),
  VIAPROXY_IDLE_TIMEOUT_MS: z.coerce.number().int().min(5000).max(600000).default(60000),
  VIAPROXY_START_TIMEOUT_MS: z.coerce.number().int().min(5000).max(120000).default(25000),
  VIAPROXY_BACKEND_CLIENT_VERSION: z.string().default('1.21.4'),
  DISCORD_WEBHOOK_URL: z.string().default(''),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_CHAT_ID: z.string().default(''),
});

export interface ServerConfig {
  host: string;
  port: number;
  nodeEnv: 'development' | 'production' | 'test';
  panelToken: string;
  allowedOrigins: string[];
  dataDir: string;
  dbPath: string;
  logBufferSize: number;
  swarmStaggerMinMs: number;
  swarmStaggerMaxMs: number;
  maxFallbackAttempts: number;
  viaProxyJarPath: string;
  viaProxyJavaPath: string;
  viaProxyWorkDir: string;
  viaProxyIdleTimeoutMs: number;
  viaProxyStartTimeoutMs: number;
  viaProxyClientVersion: string;
  discordWebhookUrl: string;
  telegramBotToken: string;
  telegramChatId: string;
}

export function loadServerConfig(env?: NodeJS.ProcessEnv): ServerConfig {
  if (!env) {
    loadDotEnvIfPresent();
  }
  const parsed = envSchema.parse(env ?? process.env);

  if (!isLoopbackHost(parsed.HOST) && parsed.PANEL_TOKEN.trim().length < 8) {
    throw new Error(
      `GÜVENLİK ENGELİ: HOST=${parsed.HOST} dış ağa açık olduğundan en az 8 karakterlik PANEL_TOKEN zorunludur!`
    );
  }

  const dataDir = path.resolve(parsed.DATA_DIR);
  return {
    host: parsed.HOST,
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    panelToken: parsed.PANEL_TOKEN.trim(),
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    dataDir,
    dbPath: path.join(dataDir, 'hypemc.sqlite'),
    logBufferSize: parsed.LOG_BUFFER_SIZE,
    swarmStaggerMinMs: parsed.SWARM_STAGGER_MIN_MS,
    swarmStaggerMaxMs: Math.max(parsed.SWARM_STAGGER_MIN_MS, parsed.SWARM_STAGGER_MAX_MS),
    maxFallbackAttempts: parsed.MAX_FALLBACK_ATTEMPTS,
    viaProxyJarPath: path.resolve(parsed.VIAPROXY_JAR_PATH),
    viaProxyJavaPath: parsed.VIAPROXY_JAVA_PATH,
    viaProxyWorkDir: path.resolve(parsed.VIAPROXY_WORK_DIR),
    viaProxyIdleTimeoutMs: parsed.VIAPROXY_IDLE_TIMEOUT_MS,
    viaProxyStartTimeoutMs: parsed.VIAPROXY_START_TIMEOUT_MS,
    viaProxyClientVersion: parsed.VIAPROXY_BACKEND_CLIENT_VERSION,
    discordWebhookUrl: parsed.DISCORD_WEBHOOK_URL.trim(),
    telegramBotToken: parsed.TELEGRAM_BOT_TOKEN.trim(),
    telegramChatId: parsed.TELEGRAM_CHAT_ID.trim(),
  };
}
