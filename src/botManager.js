'use strict';

const mineflayer = require('mineflayer');
const { get, run } = require('./db');

const MAX_LOGS = 200;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECT_DELAY_MS = 60000;
const TELEMETRY_INTERVAL_MS = 3000;

function extractText(node, depth = 0) {
  if (node == null || depth > 5) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (Array.isArray(node)) {
    return node.map((item) => extractText(item, depth + 1)).join('');
  }
  if (typeof node === 'object') {
    if (typeof node.toString === 'function' && node.toString !== Object.prototype.toString) {
      const str = node.toString();
      if (str && str !== '[object Object]') return str;
    }
    let out = '';
    if (node.text !== undefined) out += extractText(node.text, depth + 1);
    if (node.value !== undefined) {
      if (typeof node.value === 'string' || typeof node.value === 'number') {
        out += String(node.value);
      } else if (typeof node.value === 'object') {
        out += extractText(node.value.text || node.value.extra || node.value, depth + 1);
      }
    }
    if (node.extra !== undefined) out += extractText(node.extra, depth + 1);
    if (out) return out;
    try {
      return JSON.stringify(node);
    } catch {
      return String(node);
    }
  }
  return String(node);
}

function formatReason(reason) {
  if (!reason) return 'Bilinmeyen sebep';
  if (typeof reason === 'string') {
    const trimmed = reason.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return extractText(JSON.parse(trimmed)).trim() || trimmed;
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  return extractText(reason).trim() || 'Bilinmeyen sebep';
}

function emptyStats() {
  return {
    health: null,
    food: null,
    position: null,
    dimension: null,
    gameMode: null,
    ping: null
  };
}

class BotManager {
  constructor(io) {
    this.io = io;
    this.sessions = new Map();
  }

  resetAllStatusesOnBoot() {
    const now = new Date().toISOString();
    run(
      `UPDATE bots
       SET status = 'stopped', updated_at = ?
       WHERE status IN ('starting', 'connecting', 'online', 'reconnecting')`,
      [now]
    );
  }

  getOrCreateSession(botRow) {
    let session = this.sessions.get(botRow.id);
    if (!session) {
      session = {
        botId: botRow.id,
        userId: botRow.user_id,
        bot: null,
        status: 'stopped',
        desiredRunning: false,
        opEpoch: 0,
        reconnectTimer: null,
        reconnectAttempts: 0,
        telemetryTimer: null,
        startedAt: null,
        lastError: null,
        stats: emptyStats(),
        logs: []
      };
      this.sessions.set(botRow.id, session);
    } else {
      session.userId = botRow.user_id;
    }
    return session;
  }

  emitToUser(userId, event, payload) {
    if (!this.io || !userId) return;
    this.io.to(`user:${userId}`).emit(event, payload);
  }

  pushLog(session, level, text) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      text: cleanText.slice(0, 1000)
    };
    session.logs.push(entry);
    if (session.logs.length > MAX_LOGS) {
      session.logs.splice(0, session.logs.length - MAX_LOGS);
    }
    this.emitToUser(session.userId, 'bot:log', {
      botId: session.botId,
      entry
    });
  }

  setStatus(session, status, errorMessage = null) {
    session.status = status;
    session.lastError = errorMessage;
    try {
      run('UPDATE bots SET status = ?, updated_at = ? WHERE id = ?', [
        status,
        new Date().toISOString(),
        session.botId
      ]);
    } catch (err) {
      console.error(`[BotManager] DB durum guncelleme hatasi (${session.botId}):`, err.message);
    }
    this.emitToUser(session.userId, 'bot:status', {
      botId: session.botId,
      status,
      lastError: session.lastError,
      reconnectAttempts: session.reconnectAttempts,
      startedAt: session.startedAt,
      uptimeSeconds: this.getUptimeSeconds(session)
    });
  }

  getUptimeSeconds(session) {
    if (!session || !session.startedAt || session.status !== 'online') return 0;
    return Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000));
  }

  captureStats(session) {
    const bot = session.bot;
    if (!bot) return session.stats;

    let position = null;
    if (bot.entity && bot.entity.position) {
      position = {
        x: Math.round(bot.entity.position.x * 10) / 10,
        y: Math.round(bot.entity.position.y * 10) / 10,
        z: Math.round(bot.entity.position.z * 10) / 10
      };
    }

    const stats = {
      health: typeof bot.health === 'number' ? Math.round(bot.health * 10) / 10 : null,
      food: typeof bot.food === 'number' ? Math.round(bot.food * 10) / 10 : null,
      position,
      dimension: (bot.game && bot.game.dimension) || null,
      gameMode: (bot.game && bot.game.gameMode) || null,
      ping:
        bot.player && typeof bot.player.ping === 'number'
          ? bot.player.ping
          : null
    };

    session.stats = stats;
    return stats;
  }

  emitTelemetry(session) {
    const stats = this.captureStats(session);
    this.emitToUser(session.userId, 'bot:telemetry', {
      botId: session.botId,
      stats,
      uptimeSeconds: this.getUptimeSeconds(session)
    });
  }

  clearTimers(session) {
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
    if (session.telemetryTimer) {
      clearInterval(session.telemetryTimer);
      session.telemetryTimer = null;
    }
  }

  startTelemetry(session) {
    if (session.telemetryTimer) {
      clearInterval(session.telemetryTimer);
    }
    session.telemetryTimer = setInterval(() => {
      if (!session.bot || session.status !== 'online') return;
      this.emitTelemetry(session);
    }, TELEMETRY_INTERVAL_MS);
  }

  destroyBotInstance(bot, reason = 'Durduruldu') {
    if (!bot) return;
    try {
      bot.removeAllListeners();
    } catch {}
    try {
      if (typeof bot.quit === 'function') {
        bot.quit(reason);
      }
    } catch {}
    try {
      if (bot._client && !bot._client.ended && typeof bot._client.end === 'function') {
        bot._client.end(reason);
      }
    } catch {}
  }

  scheduleReconnect(session, botId) {
    if (session.reconnectTimer) return;
    if (session.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.pushLog(
        session,
        'error',
        `Maksimum yeniden baglanma denemesine (${MAX_RECONNECT_ATTEMPTS}) ulasildi.`
      );
      session.desiredRunning = false;
      this.setStatus(session, 'error', session.lastError || 'Maksimum yeniden baglanma denemesi asildi');
      return;
    }

    session.reconnectAttempts += 1;
    const delayMs = Math.min(
      BASE_RECONNECT_DELAY_MS * Math.pow(2, session.reconnectAttempts - 1),
      MAX_RECONNECT_DELAY_MS
    );

    this.setStatus(session, 'reconnecting', session.lastError);
    this.pushLog(
      session,
      'warn',
      `${Math.round(delayMs / 1000)} saniye sonra yeniden baglanilacak (deneme ${session.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}).`
    );

    const epochAtSchedule = session.opEpoch;
    session.reconnectTimer = setTimeout(() => {
      session.reconnectTimer = null;
      if (session.opEpoch !== epochAtSchedule || !session.desiredRunning) return;
      this.connect(botId, { isReconnect: true });
    }, delayMs);
  }

  startBot(botId) {
    const botRow = get('SELECT * FROM bots WHERE id = ?', [botId]);
    if (!botRow) {
      throw new Error('Bot bulunamadi');
    }

    const session = this.getOrCreateSession(botRow);
    if (session.bot && (session.status === 'online' || session.status === 'connecting' || session.status === 'starting')) {
      return this.getSnapshot(botRow);
    }

    this.clearTimers(session);
    session.opEpoch += 1;
    session.desiredRunning = true;
    session.reconnectAttempts = 0;
    session.lastError = null;
    session.stats = emptyStats();
    session.startedAt = null;

    this.connect(botId, { isReconnect: false });
    return this.getSnapshot(get('SELECT * FROM bots WHERE id = ?', [botId]) || botRow);
  }

  connect(botId, { isReconnect = false } = {}) {
    const botRow = get('SELECT * FROM bots WHERE id = ?', [botId]);
    if (!botRow) return;

    const session = this.getOrCreateSession(botRow);
    if (!session.desiredRunning) return;

    if (session.bot) {
      const oldBot = session.bot;
      session.bot = null;
      this.destroyBotInstance(oldBot, 'Yeni baglanti baslatildi');
    }

    this.setStatus(session, 'connecting', null);
    this.pushLog(
      session,
      'system',
      `${isReconnect ? 'Yeniden baglaniliyor' : 'Baglaniliyor'}: ${botRow.host}:${botRow.port} (${botRow.mc_username}, surum: ${botRow.version})`
    );

    const options = {
      host: botRow.host,
      port: Number(botRow.port) || 25565,
      username: botRow.mc_username,
      auth: botRow.auth_type === 'microsoft' ? 'microsoft' : 'offline',
      checkTimeoutInterval: 30000
    };

    if (botRow.version && botRow.version !== 'auto') {
      options.version = botRow.version;
    }

    if (options.auth === 'microsoft') {
      options.onMsaCode = (data) => {
        this.pushLog(
          session,
          'warn',
          `Microsoft dogrulama: ${data.verification_uri} adresinde ${data.user_code} kodunu gir.`
        );
      };
    }

    let bot;
    try {
      bot = mineflayer.createBot(options);
    } catch (err) {
      const msg = err && err.message ? err.message : 'Mineflayer baslatilamadi';
      this.pushLog(session, 'error', `Baslatma hatasi: ${msg}`);
      session.lastError = msg;
      if (botRow.auto_reconnect === 1 && session.desiredRunning) {
        this.scheduleReconnect(session, botId);
      } else {
        session.desiredRunning = false;
        this.setStatus(session, 'error', msg);
      }
      return;
    }

    session.bot = bot;

    bot.on('login', () => {
      if (session.bot !== bot) return;
      this.pushLog(session, 'system', `Sunucuya giris yapildi (${bot.version || botRow.version}).`);
    });

    bot.on('spawn', () => {
      if (session.bot !== bot) return;
      session.reconnectAttempts = 0;
      session.startedAt = Date.now();
      this.setStatus(session, 'online', null);
      this.pushLog(session, 'system', 'Bot dunyaya dogdu ve aktif.');
      this.emitTelemetry(session);
      this.startTelemetry(session);
    });

    bot.on('health', () => {
      if (session.bot !== bot) return;
      this.emitTelemetry(session);
    });

    bot.on('message', (jsonMsg) => {
      if (session.bot !== bot) return;
      try {
        const text = jsonMsg.toString().trim();
        if (text) this.pushLog(session, 'chat', text);
      } catch {}
    });

    bot.on('kicked', (reason) => {
      if (session.bot !== bot) return;
      const msg = formatReason(reason);
      session.lastError = `Atildi: ${msg}`;
      this.pushLog(session, 'warn', `Sunucudan atildi: ${msg}`);
    });

    bot.on('error', (err) => {
      if (session.bot !== bot) return;
      const msg = err && err.message ? err.message : String(err);
      session.lastError = msg;
      this.pushLog(session, 'error', `Baglanti hatasi: ${msg}`);
    });

    bot.on('end', (reason) => {
      if (session.bot !== bot) return;
      session.bot = null;
      if (session.telemetryTimer) {
        clearInterval(session.telemetryTimer);
        session.telemetryTimer = null;
      }
      session.startedAt = null;
      session.stats = emptyStats();

      const endText = reason ? formatReason(reason) : 'Baglanti kapandi';
      this.pushLog(session, 'system', `Baglanti sonlandi: ${endText}`);

      const latestRow = get('SELECT auto_reconnect FROM bots WHERE id = ?', [botId]);
      const autoReconnect = latestRow && Number(latestRow.auto_reconnect) === 1;

      if (session.desiredRunning && autoReconnect) {
        this.scheduleReconnect(session, botId);
      } else {
        session.desiredRunning = false;
        const finalStatus = session.lastError ? 'error' : 'stopped';
        this.setStatus(session, finalStatus, session.lastError);
      }
    });
  }

  stopBot(botId, { reason = 'Kullanici tarafindan durduruldu', status = 'stopped' } = {}) {
    const botRow = get('SELECT * FROM bots WHERE id = ?', [botId]);
    const session = this.sessions.get(botId);

    if (!session) {
      if (botRow) {
        run('UPDATE bots SET status = ?, updated_at = ? WHERE id = ?', [
          status,
          new Date().toISOString(),
          botId
        ]);
      }
      return botRow ? this.getSnapshot(get('SELECT * FROM bots WHERE id = ?', [botId]) || botRow) : null;
    }

    session.opEpoch += 1;
    session.desiredRunning = false;
    this.clearTimers(session);

    const oldBot = session.bot;
    session.bot = null;
    session.startedAt = null;
    session.stats = emptyStats();
    session.reconnectAttempts = 0;

    if (oldBot) {
      this.destroyBotInstance(oldBot, reason);
    }

    this.pushLog(session, 'system', reason);
    this.setStatus(session, status, null);

    return botRow ? this.getSnapshot(get('SELECT * FROM bots WHERE id = ?', [botId]) || botRow) : null;
  }

  async restartBot(botId) {
    const botRow = get('SELECT * FROM bots WHERE id = ?', [botId]);
    if (!botRow) {
      throw new Error('Bot bulunamadi');
    }

    const session = this.getOrCreateSession(botRow);
    this.stopBot(botId, { reason: 'Yeniden baslatiliyor...', status: 'reconnecting' });
    const epochAfterStop = session.opEpoch;

    await new Promise((resolve) => setTimeout(resolve, 800));

    if (session.opEpoch !== epochAfterStop) {
      return this.getSnapshot(get('SELECT * FROM bots WHERE id = ?', [botId]) || botRow);
    }

    return this.startBot(botId);
  }

  sendChat(botId, message) {
    const session = this.sessions.get(botId);
    if (!session || !session.bot || session.status !== 'online') {
      throw new Error('Bot su anda cevrimici degil');
    }
    const clean = typeof message === 'string' ? message.trim() : '';
    if (!clean) {
      throw new Error('Mesaj bos olamaz');
    }
    if (clean.length > 256) {
      throw new Error('Mesaj en fazla 256 karakter olabilir');
    }
    session.bot.chat(clean);
    this.pushLog(session, 'outgoing', clean);
    return { sent: true, message: clean };
  }

  getLogs(botId, limit = 100) {
    const session = this.sessions.get(botId);
    if (!session) return [];
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), MAX_LOGS);
    return session.logs.slice(-safeLimit);
  }

  removeBot(botId) {
    const session = this.sessions.get(botId);
    if (session) {
      this.stopBot(botId, { reason: 'Bot silindi', status: 'stopped' });
      this.sessions.delete(botId);
    }
  }

  shutdownAll() {
    for (const botId of this.sessions.keys()) {
      try {
        this.stopBot(botId, { reason: 'Sunucu kapatiliyor', status: 'stopped' });
      } catch {}
    }
  }

  getSnapshot(botRow) {
    const session = this.sessions.get(botRow.id);
    let config = {};
    try {
      config = botRow.config_json ? JSON.parse(botRow.config_json) : {};
    } catch {
      config = {};
    }

    return {
      id: botRow.id,
      name: botRow.name,
      host: botRow.host,
      port: Number(botRow.port),
      mcUsername: botRow.mc_username,
      version: botRow.version,
      authType: botRow.auth_type,
      autoReconnect: Number(botRow.auto_reconnect) === 1,
      config,
      status: session ? session.status : botRow.status,
      lastError: session ? session.lastError : null,
      reconnectAttempts: session ? session.reconnectAttempts : 0,
      uptimeSeconds: this.getUptimeSeconds(session),
      stats: session ? session.stats : emptyStats(),
      createdAt: botRow.created_at,
      updatedAt: botRow.updated_at
    };
  }
}

module.exports = BotManager;
