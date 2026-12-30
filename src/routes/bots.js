'use strict';

const crypto = require('crypto');
const express = require('express');
const { get, all, run } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { normalizeConfig } = require('../automation');

const HOST_RE = /^[a-zA-Z0-9.:-]+$/;
const MC_USER_RE = /^[a-zA-Z0-9_]{3,16}$/;
const VER_RE = /^\d+\.\d+(\.\d+)?$/;
const ACTIVE = new Set(['starting', 'connecting', 'online', 'reconnecting']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const findBot = (id, uid) => get('SELECT * FROM bots WHERE id = ? AND user_id = ?', [id, uid]);

function vPort(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

function vHost(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && s.length <= 253 && HOST_RE.test(s) ? s : null;
}

function vVer(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s === 'auto') return 'auto';
  return s.length <= 20 && VER_RE.test(s) ? s : null;
}

function vMcUser(v, auth) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (auth === 'microsoft') return s.length >= 3 && s.length <= 120 ? s : null;
  return MC_USER_RE.test(s) ? s : null;
}

module.exports = function createBotsRouter(botManager) {
  const router = express.Router();
  router.use(requireAuth);

  // GET /api/bots
  router.get('/', (req, res) => {
    try {
      const rows = all('SELECT * FROM bots WHERE user_id = ? ORDER BY created_at DESC', [req.user.id]);
      const bots = rows.map((r) => botManager.getSnapshot(r));
      return res.json({ bots, count: bots.length, maxBots: Number(req.user.max_bots) || 3 });
    } catch (e) {
      console.error('[Bots List]:', e);
      return res.status(500).json({ error: 'Botlar listelenemedi.' });
    }
  });

  // POST /api/bots
  router.post('/', (req, res) => {
    try {
      const total = Number((get('SELECT COUNT(*) AS total FROM bots WHERE user_id = ?', [req.user.id]) || {}).total || 0);
      const maxBots = Number(req.user.max_bots) || 3;
      if (total >= maxBots) return res.status(403).json({ error: `Maksimum bot limitinize (${maxBots}) ulastiniz.` });

      const b = isObj(req.body) ? req.body : {};
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      const host = vHost(b.host);
      const port = b.port === undefined || b.port === '' ? 25565 : vPort(b.port);
      const rawAuth = b.authType ?? b.auth_type ?? 'offline';
      const auth = rawAuth === 'microsoft' ? 'microsoft' : rawAuth === 'offline' ? 'offline' : null;
      const mcUser = auth ? vMcUser(b.mcUsername ?? b.mc_username, auth) : null;
      const ver = b.version === undefined || b.version === '' ? 'auto' : vVer(b.version);
      const rawRec = b.autoReconnect ?? b.auto_reconnect;
      const autoRec = rawRec === undefined ? 1 : rawRec ? 1 : 0;

      if (name.length < 1 || name.length > 40) return res.status(400).json({ error: 'Bot adi 1-40 karakter olmalidir.' });
      if (!host) return res.status(400).json({ error: 'Gecerli bir sunucu adresi girin.' });
      if (port === null) return res.status(400).json({ error: 'Port 1-65535 arasinda olmalidir.' });
      if (!auth) return res.status(400).json({ error: 'authType offline veya microsoft olmalidir.' });
      if (!mcUser) return res.status(400).json({ error: auth === 'microsoft' ? 'Gecerli Microsoft hesabi girin.' : 'Minecraft adi 3-16 karakter (harf, rakam, _) olmalidir.' });
      if (!ver) return res.status(400).json({ error: 'Surum auto veya 1.21.4 formatinda olmalidir.' });

      if (b.config !== undefined && !isObj(b.config)) return res.status(400).json({ error: 'config JSON nesnesi olmalidir.' });
      const cfgJson = JSON.stringify(normalizeConfig(b.config || {}));
      if (cfgJson.length > 8192) return res.status(400).json({ error: 'config boyutu cok buyuk (maks 8KB).' });

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      run(
        `INSERT INTO bots (id, user_id, name, host, port, mc_username, version, auth_type, status, auto_reconnect, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stopped', ?, ?, ?, ?)`,
        [id, req.user.id, name, host, port, mcUser, ver, auth, autoRec, cfgJson, now, now]
      );
      return res.status(201).json({ message: 'Bot olusturuldu', bot: botManager.getSnapshot(findBot(id, req.user.id)) });
    } catch (e) {
      console.error('[Bots Create]:', e);
      return res.status(500).json({ error: 'Bot olusturulamadi.' });
    }
  });

  // GET /api/bots/:id
  router.get('/:id', (req, res) => {
    const bot = findBot(req.params.id, req.user.id);
    return bot ? res.json({ bot: botManager.getSnapshot(bot) }) : res.status(404).json({ error: 'Bot bulunamadi.' });
  });

  // PATCH /api/bots/:id
  router.patch('/:id', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });

      const b = isObj(req.body) ? req.body : {};
      let { name, host, port, auth_type: auth, mc_username: mcUser, version: ver, auto_reconnect: autoRec } = bot;
      port = Number(port);
      autoRec = Number(autoRec);
      let connChanged = false;
      let fieldsChanged = false;

      if (b.name !== undefined) {
        const s = typeof b.name === 'string' ? b.name.trim() : '';
        if (s.length < 1 || s.length > 40) return res.status(400).json({ error: 'Bot adi 1-40 karakter olmalidir.' });
        name = s; fieldsChanged = true;
      }
      if (b.host !== undefined) {
        const s = vHost(b.host);
        if (!s) return res.status(400).json({ error: 'Gecerli bir sunucu adresi girin.' });
        if (s !== host) connChanged = true;
        host = s; fieldsChanged = true;
      }
      if (b.port !== undefined) {
        const p = vPort(b.port);
        if (p === null) return res.status(400).json({ error: 'Port 1-65535 arasinda olmalidir.' });
        if (p !== port) connChanged = true;
        port = p; fieldsChanged = true;
      }
      const rawAuth = b.authType ?? b.auth_type;
      if (rawAuth !== undefined) {
        if (rawAuth !== 'offline' && rawAuth !== 'microsoft') return res.status(400).json({ error: 'authType offline veya microsoft olmalidir.' });
        if (rawAuth !== auth) connChanged = true;
        auth = rawAuth; fieldsChanged = true;
      }
      const rawUser = b.mcUsername ?? b.mc_username;
      if (rawUser !== undefined || rawAuth !== undefined) {
        const u = vMcUser(rawUser !== undefined ? rawUser : mcUser, auth);
        if (!u) return res.status(400).json({ error: auth === 'microsoft' ? 'Gecerli Microsoft hesabi girin.' : 'Minecraft adi 3-16 karakter (harf, rakam, _) olmalidir.' });
        if (u !== mcUser) connChanged = true;
        mcUser = u; fieldsChanged = true;
      }
      if (b.version !== undefined) {
        const v = vVer(b.version);
        if (!v) return res.status(400).json({ error: 'Surum auto veya 1.21.4 formatinda olmalidir.' });
        if (v !== ver) connChanged = true;
        ver = v; fieldsChanged = true;
      }
      const rawRec = b.autoReconnect ?? b.auto_reconnect;
      if (rawRec !== undefined) { autoRec = rawRec ? 1 : 0; fieldsChanged = true; }

      const hasCfg = b.config !== undefined;
      if (hasCfg) {
        if (!isObj(b.config)) return res.status(400).json({ error: 'config JSON nesnesi olmalidir.' });
        if (JSON.stringify(b.config).length > 8192) return res.status(400).json({ error: 'config boyutu cok buyuk (maks 8KB).' });
      }
      if (!fieldsChanged && !hasCfg) return res.status(400).json({ error: 'Guncellenecek alan gonderin.' });

      if (fieldsChanged) {
        run(
          `UPDATE bots SET name = ?, host = ?, port = ?, mc_username = ?, version = ?, auth_type = ?, auto_reconnect = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
          [name, host, port, mcUser, ver, auth, autoRec, new Date().toISOString(), bot.id, req.user.id]
        );
      }

      const snap = hasCfg
        ? botManager.updateConfig(bot.id, b.config)
        : botManager.getSnapshot(findBot(bot.id, req.user.id));
      return res.json({ message: 'Bot guncellendi', bot: snap, restartRequired: connChanged && ACTIVE.has(snap.status) });
    } catch (e) {
      console.error('[Bots Update]:', e);
      return res.status(500).json({ error: 'Bot guncellenemedi.' });
    }
  });

  // DELETE /api/bots/:id
  router.delete('/:id', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      botManager.removeBot(bot.id);
      run('DELETE FROM bots WHERE id = ? AND user_id = ?', [bot.id, req.user.id]);
      return res.json({ message: 'Bot silindi', id: bot.id });
    } catch (e) {
      console.error('[Bots Delete]:', e);
      return res.status(500).json({ error: 'Bot silinemedi.' });
    }
  });

  // POST /api/bots/:id/start | /stop | /restart
  router.post('/:id/start', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      return res.json({ message: 'Bot baslatildi', bot: botManager.startBot(bot.id) });
    } catch (e) { return res.status(500).json({ error: e.message || 'Bot baslatilamadi.' }); }
  });

  router.post('/:id/stop', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      return res.json({ message: 'Bot durduruldu', bot: botManager.stopBot(bot.id) });
    } catch (e) { return res.status(500).json({ error: e.message || 'Bot durdurulamadi.' }); }
  });

  router.post('/:id/restart', async (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      return res.json({ message: 'Bot yeniden baslatildi', bot: await botManager.restartBot(bot.id) });
    } catch (e) { return res.status(500).json({ error: e.message || 'Bot yeniden baslatilamadi.' }); }
  });

  // POST /api/bots/:id/chat
  router.post('/:id/chat', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      return res.json(botManager.sendChat(bot.id, (isObj(req.body) ? req.body : {}).message));
    } catch (e) {
      const m = e.message || 'Mesaj gonderilemedi.';
      return res.status(m.includes('cevrimici') ? 409 : m.includes('bos') || m.includes('256') ? 400 : 500).json({ error: m });
    }
  });

  // GET /api/bots/:id/logs
  router.get('/:id/logs', (req, res) => {
    const bot = findBot(req.params.id, req.user.id);
    if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
    return res.json({ botId: bot.id, logs: botManager.getLogs(bot.id, Number(req.query.limit) || 100) });
  });

  // GET | PATCH | PUT /api/bots/:id/config — Otomasyon ayarlari
  router.get('/:id/config', (req, res) => {
    const bot = findBot(req.params.id, req.user.id);
    if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
    return res.json({ botId: bot.id, config: botManager.getSnapshot(bot).config });
  });

  const saveConfig = (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      if (!isObj(req.body)) return res.status(400).json({ error: 'Gecerli bir JSON nesnesi gonderin.' });
      if (req.body.config !== undefined && !isObj(req.body.config)) {
        return res.status(400).json({ error: 'config JSON nesnesi olmalidir.' });
      }
      const patch = req.body.config !== undefined ? req.body.config : req.body;
      if (JSON.stringify(patch).length > 8192) return res.status(400).json({ error: 'config boyutu cok buyuk (maks 8KB).' });
      const snap = botManager.updateConfig(bot.id, patch);
      return res.json({ message: 'Otomasyon ayarlari kaydedildi.', config: snap.config, bot: snap });
    } catch (e) {
      console.error('[Bots Config]:', e);
      return res.status(500).json({ error: 'Otomasyon ayarlari kaydedilemedi.' });
    }
  };
  router.patch('/:id/config', saveConfig);
  router.put('/:id/config', saveConfig);

  // POST /api/bots/:id/move — Temel koordinata yurume
  router.post('/:id/move', (req, res) => {
    try {
      const bot = findBot(req.params.id, req.user.id);
      if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
      const b = isObj(req.body) ? req.body : {};
      if (b.x === '' || b.x === null || b.x === undefined || b.z === '' || b.z === null || b.z === undefined) {
        return res.status(400).json({ error: 'X ve Z koordinatlari zorunludur.' });
      }
      const x = Number(b.x);
      const z = Number(b.z);
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 30000000 || Math.abs(z) > 30000000) {
        return res.status(400).json({ error: 'Gecerli X ve Z koordinatlari girin.' });
      }
      return res.json({ message: 'Hareket baslatildi.', ...botManager.moveBot(bot.id, x, z) });
    } catch (e) {
      const m = e.message || 'Hareket baslatilamadi.';
      return res.status(m.includes('cevrimici') ? 409 : m.includes('Gecerli') ? 400 : 500).json({ error: m });
    }
  });

  // POST /api/bots/:id/move/stop — Hareketi durdur
  router.post('/:id/move/stop', (req, res) => {
    const bot = findBot(req.params.id, req.user.id);
    if (!bot) return res.status(404).json({ error: 'Bot bulunamadi.' });
    return res.json({ message: 'Hareket durduruldu.', ...botManager.stopMove(bot.id) });
  });

  return router;
};
