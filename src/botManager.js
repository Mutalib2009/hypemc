'use strict';

const mineflayer = require('mineflayer');
const { get, run } = require('./db');
const { BotAutomation, normalizeConfig } = require('./automation');

const MAX_LOGS = 200;
const MAX_RECONNECT = 5;
const BASE_DELAY = 5000;
const MAX_DELAY = 60000;
const TEL_INTERVAL = 3000;

function extractText(node, depth = 0) {
  if (node == null || depth > 5) return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map((x) => extractText(x, depth + 1)).join('');
  if (typeof node.toString === 'function' && node.toString !== Object.prototype.toString) {
    const s = node.toString();
    if (s && s !== '[object Object]') return s;
  }
  let out = '';
  if (node.text !== undefined) out += extractText(node.text, depth + 1);
  if (node.value !== undefined) {
    out += typeof node.value === 'object'
      ? extractText(node.value.text || node.value.extra || node.value, depth + 1)
      : String(node.value);
  }
  if (node.extra !== undefined) out += extractText(node.extra, depth + 1);
  if (out) return out;
  try { return JSON.stringify(node); } catch { return String(node); }
}

function formatReason(reason) {
  if (!reason) return 'Bilinmeyen sebep';
  if (typeof reason === 'string') {
    const t = reason.trim();
    if (t.startsWith('{') || t.startsWith('[')) {
      try { return extractText(JSON.parse(t)).trim() || t; } catch { return t; }
    }
    return t;
  }
  return extractText(reason).trim() || 'Bilinmeyen sebep';
}

function parseCfg(raw) {
  try {
    const p = raw ? JSON.parse(raw) : {};
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch { return {}; }
}

function mergeCfg(base, patch) {
  const b = normalizeConfig(base);
  const p = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const out = {};
  ['antiAfk', 'autoEat', 'autoChat', 'autoGuard'].forEach((k) => {
    out[k] = p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])
      ? Object.assign({}, b[k], p[k]) : b[k];
  });
  return normalizeConfig(out);
}

function emptyStats() {
  return { health: null, food: null, position: null, dimension: null, gameMode: null, ping: null };
}

class BotManager {
  constructor(io) {
    this.io = io;
    this.sessions = new Map();
  }

  resetAllStatusesOnBoot() {
    run(
      "UPDATE bots SET status = 'stopped', updated_at = ? WHERE status IN ('starting','connecting','online','reconnecting')",
      [new Date().toISOString()]
    );
  }

  getOrCreateSession(row) {
    let s = this.sessions.get(row.id);
    if (!s) {
      s = {
        botId: row.id, userId: row.user_id, bot: null, automation: null,
        status: 'stopped', desiredRunning: false, opEpoch: 0,
        reconnectTimer: null, reconnectAttempts: 0, telemetryTimer: null,
        startedAt: null, lastError: null, stats: emptyStats(), logs: []
      };
      this.sessions.set(row.id, s);
    } else { s.userId = row.user_id; }
    return s;
  }

  emitToUser(userId, event, payload) {
    if (this.io && userId) this.io.to(`user:${userId}`).emit(event, payload);
  }

  pushLog(s, level, text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const entry = { ts: new Date().toISOString(), level, text: clean.slice(0, 1000) };
    s.logs.push(entry);
    if (s.logs.length > MAX_LOGS) s.logs.splice(0, s.logs.length - MAX_LOGS);
    this.emitToUser(s.userId, 'bot:log', { botId: s.botId, entry });
  }

  setStatus(s, status, errorMessage = null) {
    s.status = status;
    s.lastError = errorMessage;
    try {
      run('UPDATE bots SET status = ?, updated_at = ? WHERE id = ?', [status, new Date().toISOString(), s.botId]);
    } catch (e) { console.error(`[BotManager] DB hatasi (${s.botId}):`, e.message); }
    this.emitToUser(s.userId, 'bot:status', {
      botId: s.botId, status, lastError: s.lastError,
      reconnectAttempts: s.reconnectAttempts, startedAt: s.startedAt,
      uptimeSeconds: this.getUptimeSeconds(s)
    });
  }

  getUptimeSeconds(s) {
    if (!s || !s.startedAt || s.status !== 'online') return 0;
    return Math.max(0, Math.floor((Date.now() - s.startedAt) / 1000));
  }

  captureStats(s) {
    const b = s.bot;
    if (!b) return s.stats;
    const p = b.entity && b.entity.position;
    s.stats = {
      health: typeof b.health === 'number' ? Math.round(b.health * 10) / 10 : null,
      food: typeof b.food === 'number' ? Math.round(b.food * 10) / 10 : null,
      position: p ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(p.z * 10) / 10 } : null,
      dimension: (b.game && b.game.dimension) || null,
      gameMode: (b.game && b.game.gameMode) || null,
      ping: b.player && typeof b.player.ping === 'number' ? b.player.ping : null
    };
    return s.stats;
  }

  emitTelemetry(s) {
    this.emitToUser(s.userId, 'bot:telemetry', {
      botId: s.botId, stats: this.captureStats(s), uptimeSeconds: this.getUptimeSeconds(s)
    });
  }

  clearTimers(s) {
    if (s.reconnectTimer) { clearTimeout(s.reconnectTimer); s.reconnectTimer = null; }
    if (s.telemetryTimer) { clearInterval(s.telemetryTimer); s.telemetryTimer = null; }
  }

  startTelemetry(s) {
    if (s.telemetryTimer) clearInterval(s.telemetryTimer);
    s.telemetryTimer = setInterval(() => {
      if (s.bot && s.status === 'online') this.emitTelemetry(s);
    }, TEL_INTERVAL);
  }

  stopAutomation(s) {
    if (!s || !s.automation) return;
    const a = s.automation;
    s.automation = null;
    try { a.stop(); } catch {}
  }

  destroyBotInstance(bot, reason = 'Durduruldu') {
    if (!bot) return;
    try { bot.removeAllListeners(); } catch {}
    try { if (typeof bot.quit === 'function') bot.quit(reason); } catch {}
    try { if (bot._client && !bot._client.ended) bot._client.end(reason); } catch {}
  }

  scheduleReconnect(s, botId) {
    if (s.reconnectTimer) return;
    if (s.reconnectAttempts >= MAX_RE
