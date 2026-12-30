'use strict';

const crypto = require('crypto');
const express = require('express');
const { get, all, run } = require('../db');
const { requireAuth } = require('../middleware/auth');

const HOST_REGEX = /^[a-zA-Z0-9.:-]+$/;
const MC_USERNAME_REGEX = /^[a-zA-Z0-9_]{3,16}$/;
const VERSION_REGEX = /^\d+\.\d+(\.\d+)?$/;
const ACTIVE_STATUSES = new Set(['starting', 'connecting', 'online', 'reconnecting']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseConfigJson(raw) {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function validatePort(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    return null;
  }
  return num;
}

function validateHost(value) {
  if (typeof value !== 'string') return null;
  const host = value.trim();
  if (!host || host.length > 253 || !HOST_REGEX.test(host)) {
    return null;
  }
  return host;
}

function validateVersion(value) {
  if (typeof value !== 'string') return null;
  const version = value.trim();
  if (!version || version === 'auto') return 'auto';
  if (version.length > 20 || !VERSION_REGEX.test(version)) {
    return null;
  }
  return version;
}

function validateMcUsername(username, authType) {
  if (typeof username !== 'string') return null;
  const clean = username.trim();
  if (authType === 'microsoft') {
    if (clean.length < 3 || clean.length > 120) return null;
    return clean;
  }
  if (!MC_USERNAME_REGEX.test(clean)) return null;
  return clean;
}

function findOwnedBot(botId, userId) {
  return get('SELECT * FROM bots WHERE id = ? AND user_id = ?', [botId, userId]);
}

module.exports = function createBotsRouter(botManager) {
  const router = express.Router();

  router.use(requireAuth);

  // GET /api/bots — Kullanicinin tum botlarini listele
  router.get('/', (req, res) => {
    try {
      const rows = all(
        'SELECT * FROM bots WHERE user_id = ? ORDER BY created_at DESC',
        [req.user.id]
      );
      const bots = rows.map((row) => botManager.getSnapshot(row));
      return res.json({
        bots,
        count: bots.length,
        maxBots: Number(req.user.max_bots) || 3
      });
    } catch (err) {
      console.error('[Bots List Hatasi]:', err);
      return res.status(500).json({ error: 'Botlar listelenirken hata olustu.' });
    }
  });

  // POST /api/bots — Yeni bot olustur
  router.post('/', (req, res) => {
    try {
      const countRow = get('SELECT COUNT(*) AS total FROM bots WHERE user_id = ?', [req.user.id]);
      const currentCount = Number(countRow?.total || 0);
      const maxBots = Number(req.user.max_bots) || 3;

      if (currentCount >= maxBots) {
        return res.status(403).json({
          error: `Maksimum bot limitinize (${maxBots}) ulastiniz.`
        });
      }

      const body = isPlainObject(req.body) ? req.body : {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const host = validateHost(body.host);
      const port = body.port === undefined || body.port === '' ? 25565 : validatePort(body.port);
      const rawAuthType = body.authType ?? body.auth_type ?? 'offline';
      const authType = rawAuthType === 'microsoft' ? 'microsoft' : rawAuthType === 'offline' ? 'offline' : null;
      const rawUsername = body.mcUsername ?? body.mc_username;
      const mcUsername = authType ? validateMcUsername(rawUsername, authType) : null;
      const version = body.version === undefined || body.version === '' ? 'auto' : validateVersion(body.version);
      const rawAutoReconnect = body.autoReconnect ?? body.auto_reconnect;
      const autoReconnect = rawAutoReconnect === undefined ? 1 : rawAutoReconnect ? 1 : 0;

      if (name.length < 1 || name.length > 40) {
        return res.status(400).json({ error: 'Bot adi 1 ile 40 karakter arasinda olmalidir.' });
      }
      if (!host) {
        return res.status(400).json({ error: 'Gecerli bir sunucu adresi (host/IP) girin.' });
      }
      if (port === null) {
        return res.status(400).json({ error: 'Port 1 ile 65535 arasinda bir tam sayi olmalidir.' });
      }
      if (!authType) {
        return res.status(400).json({ error: 'authType yalnizca offline veya microsoft olabilir.' });
      }
      if (!mcUsername) {
        return res.status(400).json({
          error:
            authType === 'microsoft'
              ? 'Microsoft kullanici adi veya e-postasi 3-120 karakter olmalidir.'
              : 'Offline Minecraft kullanici adi 3-16 karakter (harf, rakam, _) olmalidir.'
        });
      }
      if (!version) {
        return res.status(400).json({ error: 'Surum auto veya 1.21.4 gibi gecerli bir formatta olmalidir.' });
      }

      let configObj = {};
      if (body.config !== undefined) {
        if (!isPlainObject(body.config)) {
          return res.status(400).json({ error: 'config bir JSON nesnesi olmalidir.' });
        }
        configObj = body.config;
      }
      const configJson = JSON.stringify(configObj);
      if (configJson.length > 8192) {
        return res.status(400).json({ error: 'config boyutu cok buyuk (maksimum 8KB).' });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      run(
        `INSERT INTO bots
         (id, user_id, name, host, port, mc_username, version, auth_type, status, auto_reconnect, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stopped', ?, ?, ?, ?)`,
        [id, req.user.id, name, host, port, mcUsername, version, authType, autoReconnect, configJson, now, now]
      );

      const created = findOwnedBot(id, req.user.id);
      return res.status(201).json({
        message: 'Bot olusturuldu',
        bot: botManager.getSnapshot(created)
      });
    } catch (err) {
      console.error('[Bots Create Hatasi]:', err);
      return res.status(500).json({ error: 'Bot olusturulurken hata olustu.' });
    }
  });

  // GET /api/bots/:id — Tek bot detayi
  router.get('/:id', (req, res) => {
    const bot = findOwnedBot(req.params.id, req.user.id);
    if (!bot) {
      return res.status(404).json({ error: 'Bot bulunamadi.' });
    }
    return res.json({ bot: botManager.getSnapshot(bot) });
  });

  // PATCH /api/bots/:id — Bot ayarlarini guncelle
  router.patch('/:id', (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      const body = isPlainObject(req.body) ? req.body : {};
      let name = bot.name;
      let host = bot.host;
      let port = Number(bot.port);
      let authType = bot.auth_type;
      let mcUsername = bot.mc_username;
      let version = bot.version;
      let autoReconnect = Number(bot.auto_reconnect);
      let configJson = bot.config_json || '{}';
      let connectionChanged = false;
      let hasUpdates = false;

      if (body.name !== undefined) {
        const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
        if (cleanName.length < 1 || cleanName.length > 40) {
          return res.status(400).json({ error: 'Bot adi 1 ile 40 karakter arasinda olmalidir.' });
        }
        name = cleanName;
        hasUpdates = true;
      }

      if (body.host !== undefined) {
        const cleanHost = validateHost(body.host);
        if (!cleanHost) {
          return res.status(400).json({ error: 'Gecerli bir sunucu adresi (host/IP) girin.' });
        }
        if (cleanHost !== host) connectionChanged = true;
        host = cleanHost;
        hasUpdates = true;
      }

      if (body.port !== undefined) {
        const cleanPort = validatePort(body.port);
        if (cleanPort === null) {
          return res.status(400).json({ error: 'Port 1 ile 65535 arasinda bir tam sayi olmalidir.' });
        }
        if (cleanPort !== port) connectionChanged = true;
        port = cleanPort;
        hasUpdates = true;
      }

      const rawAuthType = body.authType ?? body.auth_type;
      if (rawAuthType !== undefined) {
        if (rawAuthType !== 'offline' && rawAuthType !== 'microsoft') {
          return res.status(400).json({ error: 'authType yalnizca offline veya microsoft olabilir.' });
        }
        if (rawAuthType !== authType) connectionChanged = true;
        authType = rawAuthType;
        hasUpdates = true;
      }

      const rawUsername = body.mcUsername ?? body.mc_username;
      if (rawUsername !== undefined || rawAuthType !== undefined) {
        const candidateUsername = rawUsername !== undefined ? rawUsername : mcUsername;
        const cleanUsername = validateMcUsername(candidateUsername, authType);
        if (!cleanUsername) {
          return res.status(400).json({
            error:
              authType === 'microsoft'
                ? 'Microsoft kullanici adi veya e-postasi 3-120 karakter olmalidir.'
                : 'Offline Minecraft kullanici adi 3-16 karakter (harf, rakam, _) olmalidir.'
          });
        }
        if (cleanUsername !== mcUsername) connectionChanged = true;
        mcUsername = cleanUsername;
        hasUpdates = true;
      }

      if (body.version !== undefined) {
        const cleanVersion = validateVersion(body.version);
        if (!cleanVersion) {
          return res.status(400).json({ error: 'Surum auto veya 1.21.4 gibi gecerli bir formatta olmalidir.' });
        }
        if (cleanVersion !== version) connectionChanged = true;
        version = cleanVersion;
        hasUpdates = true;
      }

      const rawAutoReconnect = body.autoReconnect ?? body.auto_reconnect;
      if (rawAutoReconnect !== undefined) {
        autoReconnect = rawAutoReconnect ? 1 : 0;
        hasUpdates = true;
      }

      if (body.config !== undefined) {
        if (!isPlainObject(body.config)) {
          return res.status(400).json({ error: 'config bir JSON nesnesi olmalidir.' });
        }
        const merged = { ...parseConfigJson(bot.config_json), ...body.config };
        const serialized = JSON.stringify(merged);
        if (serialized.length > 8192) {
          return res.status(400).json({ error: 'config boyutu cok buyuk (maksimum 8KB).' });
        }
        configJson = serialized;
        hasUpdates = true;
      }

      if (!hasUpdates) {
        return res.status(400).json({ error: 'Guncellenecek en az bir alan gonderin.' });
      }

      const now = new Date().toISOString();
      run(
        `UPDATE bots
         SET name = ?, host = ?, port = ?, mc_username = ?, version = ?, auth_type = ?, auto_reconnect = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [name, host, port, mcUsername, version, authType, autoReconnect, configJson, now, bot.id, req.user.id]
      );

      const updated = findOwnedBot(bot.id, req.user.id);
      const snapshot = botManager.getSnapshot(updated);
      const restartRequired = connectionChanged && ACTIVE_STATUSES.has(snapshot.status);

      return res.json({
        message: 'Bot guncellendi',
        bot: snapshot,
        restartRequired
      });
    } catch (err) {
      console.error('[Bots Update Hatasi]:', err);
      return res.status(500).json({ error: 'Bot guncellenirken hata olustu.' });
    }
  });

  // DELETE /api/bots/:id — Botu durdur ve sil
  router.delete('/:id', (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      botManager.removeBot(bot.id);
      run('DELETE FROM bots WHERE id = ? AND user_id = ?', [bot.id, req.user.id]);

      return res.json({ message: 'Bot silindi', id: bot.id });
    } catch (err) {
      console.error('[Bots Delete Hatasi]:', err);
      return res.status(500).json({ error: 'Bot silinirken hata olustu.' });
    }
  });

  // POST /api/bots/:id/start — Botu baslat
  router.post('/:id/start', (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      const snapshot = botManager.startBot(bot.id);
      return res.json({ message: 'Bot baslatildi', bot: snapshot });
    } catch (err) {
      console.error('[Bots Start Hatasi]:', err);
      return res.status(500).json({ error: err.message || 'Bot baslatilamadi.' });
    }
  });

  // POST /api/bots/:id/stop — Botu durdur
  router.post('/:id/stop', (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      const snapshot = botManager.stopBot(bot.id);
      return res.json({ message: 'Bot durduruldu', bot: snapshot });
    } catch (err) {
      console.error('[Bots Stop Hatasi]:', err);
      return res.status(500).json({ error: err.message || 'Bot durdurulamadi.' });
    }
  });

  // POST /api/bots/:id/restart — Botu yeniden baslat
  router.post('/:id/restart', async (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      const snapshot = await botManager.restartBot(bot.id);
      return res.json({ message: 'Bot yeniden baslatildi', bot: snapshot });
    } catch (err) {
      console.error('[Bots Restart Hatasi]:', err);
      return res.status(500).json({ error: err.message || 'Bot yeniden baslatilamadi.' });
    }
  });

  // POST /api/bots/:id/chat — Bota sohbet mesaji veya komut gonder
  router.post('/:id/chat', (req, res) => {
    try {
      const bot = findOwnedBot(req.params.id, req.user.id);
      if (!bot) {
        return res.status(404).json({ error: 'Bot bulunamadi.' });
      }

      const body = isPlainObject(req.body) ? req.body : {};
      const result = botManager.sendChat(bot.id, body.message);
      return res.json(result);
    } catch (err) {
      const msg = err && err.message ? err.message : 'Mesaj gonderilemedi.';
      const status = msg.includes('cevrimici') ? 409 : msg.includes('bos') || msg.includes('256') ? 400 : 500;
      return res.status(status).json({ error: msg });
    }
  });

  // GET /api/bots/:id/logs — Son konsol loglarini getir
  router.get('/:id/logs', (req, res) => {
    const bot = findOwnedBot(req.params.id, req.user.id);
    if (!bot) {
      return res.status(404).json({ error: 'Bot bulunamadi.' });
    }

    const limit = Number(req.query.limit) || 100;
    const logs = botManager.getLogs(bot.id, limit);
    return res.json({ botId: bot.id, logs });
  });

  return router;
};
