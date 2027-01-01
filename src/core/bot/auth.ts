import fs from 'node:fs';
import path from 'node:path';
import type { MicrosoftDeviceCode } from '../../shared/types.js';

export interface MsaCallbackData {
  user_code: string;
  verification_uri: string;
  message: string;
  expires_in: number;
}

export function getAuthCacheDir(dataDir: string): string {
  const dir = path.resolve(dataDir, 'auth-cache');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function toDeviceCodeSnapshot(data: MsaCallbackData): MicrosoftDeviceCode {
  return {
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    message: data.message,
    expiresAt: Date.now() + Math.max(60, data.expires_in) * 1000,
  };
}
