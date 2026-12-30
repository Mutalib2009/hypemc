'use strict';
const mineflayer = require('mineflayer');
const { get, run } = require('./db');
const { BotAutomation, normalizeConfig } = require('./automation');
const MAX_LOGS = 200, MAX_REC = 5, BASE_D = 5000, MAX_D = 60000, TEL_MS = 3000;
const emptyStats = () => ({ health: null, food: null, position: null, dimension: null, gameMode: null, ping: null });

function extractText(n, d = 0) {
  if (n == null || d > 5) return '';
  if (typeof n !== 'object') return String(n);
  if (Array.isArray(n)) return n.map((x) => extractText(x, d + 1)).join('');
  if (typeof n.toString === 'function' && n.toString !== Object.prototype.toString) { const s = n.toString(); if (s && s !== '[object Object]') return s; }
  let o = n.text !== undefined ? extractText(n.text, d + 1) : '';
  if (n.value !== undefined) o += typeof n.value === 'object' ? extractText(n.value.text || n.value.extra || n.value, d + 1) : String(n.value);
  if (n.extra !== undefined) o += extractText(n.extra, d + 1);
  if (o) return o;
  try { return JSON.stringify(n); } catch { return String(n); }
}
function fmtReason(r) {
  if (!r) return 'Bilinmeyen sebep';
  if (typeof r === 'string') {
    const t = r.trim();
    if (t.startsWith('{') || t.startsWith('[')) { try { return extractText(JSON.parse(t)).trim() || t; } catch { return t; } }
    return t;
  }
  return extractText(r).trim() || 'Bilinmeyen sebep';
}
function parseCfg(raw) { try { const p = raw ? JSON.parse(raw) : {}; return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; } catch { return {}; } }
function mergeCfg(base, patch) {
  const b = normalizeConfig(base), p = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}, o = {};
  ['antiAfk', 'autoEat', 'autoChat', 'autoGuard'].forEach((k) => { o[k] = p[k] && typeof p[k] === 'object' && !Array.isArray(p[k]) ? Object.assign({}, b[k], p[k]) : b[k]; });
  return normalizeConfig(o);
}

class BotManager {
  constructor(io) { this.io = io; this.sessions = new Map(); }
  resetAllStatusesOnBoot() { run("UPDATE bots SET status='stopped', updated_at=? WHERE status IN ('starting','connecting','online','reconnecting')", [new Date().toISOString()]); }
  getSession(row) {
    let s = this.sessions.get(row.id);
    if (!s) {
      s = { botId: row.id, userId: row.user_id, bot: null, automation: null, status: 'stopped', desiredRunning: false, opEpoch: 0, reconnectTimer: null, reconnectAttempts: 0, telemetryTimer: null, startedAt: null, lastError: null, stats: emptyStats(), logs: [] };
      this.sessions.set(row.id, s);
    } else s.userId = row.user_id;
    return s;
  }
  emit(uid, ev, p) { if (this.io && uid) this.io.to('user:' + uid).emit(ev, p); }
  log(s, level, text) {
    const clean = String(text || '').trim(); if (!clean) return;
    const entry = { ts: new Date().toISOString(), level, text: clean.slice(0, 1000) };
    s.logs.push(entry); if (s.logs.length > MAX_LOGS) s.logs.splice(0, s.logs.length - MAX_LOGS);
    this.emit(s.userId, 'bot:log', { botId: s.botId, entry });
  }
  upSec(s) { return (!s || !s.startedAt || s.status !== 'online') ? 0 : Math.max(0, Math.floor((Date.now() - s.startedAt) / 1000)); }
  setStatus(s, status, err = null) {
    s.status = status; s.lastError = err;
    try { run('UPDATE bots SET status=?, updated_at=? WHERE id=?', [status, new Date().toISOString(), s.botId]); } catch (e) { console.error('[BotManager] DB:', e.message); }
    this.emit(s.userId, 'bot:status', { botId: s.botId, status, lastError: err, reconnectAttempts: s.reconnectAttempts, startedAt: s.startedAt, uptimeSeconds: this.upSec(s) });
  }
  capStats(s) {
    const b = s.bot; if (!b) return s.stats;
    const p = b.entity && b.entity.position;
    s.stats = {
      health: typeof b.health === 'number' ? Math.round(b.health * 10) / 10 : null,
      food: typeof b.food === 'number' ? Math.round(b.food * 10) / 10 : null,
      position: p ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(p.z * 10) / 10 } : null,
      dimension: (b.game && b.game.dimension) || null, gameMode: (b.game && b.game.gameMode) || null,
      ping: b.player && typeof b.player.ping === 'number' ? b.player.ping : null
    };
    return s.stats;
  }
  emitTel(s) { this.emit(s.userId, 'bot:telemetry', { botId: s.botId, stats: this.capStats(s), uptimeSeconds: this.upSec(s) }); }
  clearT(s) { if (s.reconnectTimer) { clearTimeout(s.reconnectTimer); s.reconnectTimer = null; } if (s.telemetryTimer) { clearInterval(s.telemetryTimer); s.telemetryTimer = null; } }
  stopAuto(s) { if (!s || !s.automation) return; const a = s.automation; s.automation = null; try { a.stop(); } catch {} }
  killBot(b, r = 'Durduruldu') { if (!b) return; try { b.removeAllListeners(); } catch {} try { if (typeof b.quit === 'function') b.quit(r); } catch {} try { if (b._client && !b._client.ended) b._client.end(r); } catch {} }
  schedRec(s, id) {
    if (s.reconnectTimer) return;
    if (s.reconnectAttempts >= MAX_REC) { this.log(s, 'error', 'Maks yeniden baglanma (' + MAX_REC + ') asildi.'); s.desiredRunning = false; return this.setStatus(s, 'error', s.lastError || 'Yeniden baglanma limiti asildi'); }
    const d = Math.min(BASE_D * Math.pow(2, s.reconnectAttempts++), MAX_D), ep = s.opEpoch;
    this.setStatus(s, 'reconnecting', s.lastError);
    this.log(s, 'warn', Math.round(d / 1000) + 'sn sonra yeniden baglanilacak (' + s.reconnectAttempts + '/' + MAX_REC + ').');
    s.reconnectTimer = setTimeout(() => { s.reconnectTimer = null; if (s.opEpoch === ep && s.desiredRunning) this.connect(id, true); }, d);
  }
  startBot(id) {
    const row = get('SELECT * FROM bots WHERE id=?', [id]); if (!row) throw new Error('Bot bulunamadi');
    const s = this.getSession(row);
    if (s.bot && (s.status === 'online' || s.status === 'connecting' || s.status === 'starting')) return this.getSnapshot(row);
    this.clearT(s); this.stopAuto(s); s.opEpoch += 1; s.desiredRunning = true; s.reconnectAttempts = 0; s.lastError = null; s.stats = emptyStats(); s.startedAt = null;
    this.connect(id, false); return this.getSnapshot(get('SELECT * FROM bots WHERE id=?', [id]) || row);
  }
  connect(id, isRec = false) {
    const row = get('SELECT * FROM bots WHERE id=?', [id]); if (!row) return;
    const s = this.getSession(row); if (!s.desiredRunning) return;
    this.stopAuto(s); if (s.bot) { const old = s.bot; s.bot = null; this.killBot(old, 'Yeni baglanti'); }
    this.setStatus(s, 'connecting', null);
    this.log(s, 'system', (isRec ? 'Yeniden baglaniliyor: ' : 'Baglaniliyor: ') + row.host + ':' + row.port + ' (' + row.mc_username + ', ' + row.version + ')');
    const opts = { host: row.host, port: Number(row.port) || 25565, username: row.mc_username, auth: row.auth_type === 'microsoft' ? 'microsoft' : 'offline', checkTimeoutInterval: 30000 };
    if (row.version && row.version !== 'auto') opts.version = row.version;
    if (opts.auth === 'microsoft') opts.onMsaCode = (d) => this.log(s, 'warn', 'Microsoft: ' + d.verification_uri + ' -> ' + d.user_code);
    let bot;
    try { bot = mineflayer.createBot(opts); } catch (err) {
      const m = (err && err.message) || 'Mineflayer baslatilamadi'; this.log(s, 'error', 'Baslatma hatasi: ' + m); s.lastError = m;
      if (Number(row.auto_reconnect) === 1 && s.desiredRunning) this.schedRec(s, id); else { s.desiredRunning = false; this.setStatus(s, 'error', m); }
      return;
    }
    s.bot = bot;
    bot.on('login', () => { if (s.bot === bot) this.log(s, 'system', 'Sunucuya giris yapildi (' + (bot.version || row.version) + ').'); });
    bot.on('spawn', () => {
      if (s.bot !== bot) return;
      s.reconnectAttempts = 0; if (!s.startedAt) s.startedAt = Date.now();
      this.setStatus(s, 'online', null); this.log(s, 'system', 'Bot dunyaya dogdu ve aktif.'); this.stopAuto(s);
      const latest = get('SELECT config_json FROM bots WHERE id=?', [id]);
      const auto = new BotAutomation(bot, normalizeConfig(parseCfg(latest && latest.config_json)), {
        log: (l, t) => this.log(s, l, t),
        onLowHealthStop: (r) => { if (s.bot === bot) this.stopBot(id, { reason: r, status: 'stopped', error: r }); },
        onMoveState: (st) => { if (s.bot === bot) this.emit(s.userId, 'bot:move', { botId: id, ...st }); }
      });
      s.automation = auto; auto.start(); this.emitTel(s);
      if (s.telemetryTimer) clearInterval(s.telemetryTimer);
      s.telemetryTimer = setInterval(() => { if (s.bot && s.status === 'online') this.emitTel(s); }, TEL_MS);
    });
    bot.on('health', () => { if (s.bot === bot) this.emitTel(s); });
    bot.on('message', (m) => { if (s.bot !== bot) return; try { const t = m.toString().trim(); if (t) this.log(s, 'chat', t); } catch {} });
    bot.on('kicked', (r) => { if (s.bot !== bot) return; const m = fmtReason(r); s.lastError = 'Atildi: ' + m; this.log(s, 'warn', 'Sunucudan atildi: ' + m); });
    bot.on('error', (e) => { if (s.bot !== bot) return; s.lastError = (e && e.message) || String(e); this.log(s, 'error', 'Baglanti hatasi: ' + s.lastError); });
    bot.on('end', (r) => {
      if (s.bot !== bot) return;
      this.stopAuto(s); s.bot = null; if (s.telemetryTimer) { clearInterval(s.telemetryTimer); s.telemetryTimer = null; }
      s.startedAt = null; s.stats = emptyStats(); this.log(s, 'system', 'Baglanti sonlandi: ' + (r ? fmtReason(r) : 'Kapandi'));
      const latest = get('SELECT auto_reconnect FROM bots WHERE id=?', [id]);
      if (s.desiredRunning && latest && Number(latest.auto_reconnect) === 1) this.schedRec(s, id);
      else { s.desiredRunning = false; this.setStatus(s, s.lastError ? 'error' : 'stopped', s.lastError); }
    });
  }
  stopBot(id, { reason = 'Kullanici tarafindan durduruldu', status = 'stopped', error = null } = {}) {
    const row = get('SELECT * FROM bots WHERE id=?', [id]), s = this.sessions.get(id);
    if (!s) { if (row) run('UPDATE bots SET status=?, updated_at=? WHERE id=?', [status, new Date().toISOString(), id]); return row ? this.getSnapshot(get('SELECT * FROM bots WHERE id=?', [id]) || row) : null; }
    s.opEpoch += 1; s.desiredRunning = false; this.clearT(s); this.stopAuto(s);
    const old = s.bot; s.bot = null; s.startedAt = null; s.stats = emptyStats(); s.reconnectAttempts = 0;
    if (old) this.killBot(old, reason); this.log(s, 'system', reason); this.setStatus(s, status, error);
    return row ? this.getSnapshot(get('SELECT * FROM bots WHERE id=?', [id]) || row) : null;
  }
  async restartBot(id) {
    const row = get('SELECT * FROM bots WHERE id=?', [id]); if (!row) throw new Error('Bot bulunamadi');
    const s = this.getSession(row); this.stopBot(id, { reason: 'Yeniden baslatiliyor...', status: 'reconnecting' });
    const ep = s.opEpoch; await new Promise((r) => setTimeout(r, 800));
    return s.opEpoch !== ep ? this.getSnapshot(get('SELECT * FROM bots WHERE id=?', [id]) || row) : this.startBot(id);
  }
  sendChat(id, msg) {
    const s = this.sessions.get(id); if (!s || !s.bot || s.status !== 'online') throw new Error('Bot su anda cevrimici degil');
    const c = typeof msg === 'string' ? msg.trim() : ''; if (!c) throw new Error('Mesaj bos olamaz'); if (c.length > 256) throw new Error('Mesaj en fazla 256 karakter olabilir');
    s.bot.chat(c); this.log(s, 'outgoing', c); return { sent: true, message: c };
  }
  applyConfig(id, raw) {
    const cfg = normalizeConfig(raw), s = this.sessions.get(id);
    if (s) { if (s.automation) { s.automation.applyConfig(cfg); this.log(s, 'system', 'Otomasyon ayarlari guncellendi.'); } this.emit(s.userId, 'bot:config', { botId: id, config: cfg }); }
    return cfg;
  }
  updateConfig(id, patch) {
    const row = get('SELECT * FROM bots WHERE id=?', [id]); if (!row) throw new Error('Bot bulunamadi');
    const m = mergeCfg(parseCfg(row.config_json), patch);
    run('UPDATE bots SET config_json=?, updated_at=? WHERE id=?', [JSON.stringify(m), new Date().toISOString(), id]);
    this.applyConfig(id, m); return this.getSnapshot(get('SELECT * FROM bots WHERE id=?', [id]) || row);
  }
  moveBot(id, x, z) { const s = this.sessions.get(id); if (!s || !s.bot || s.status !== 'online' || !s.automation) throw new Error('Bot su anda cevrimici degil'); s.automation.moveTo(x, z); return { moving: true, target: { x: Number(x), z: Number(z) } }; }
  stopMove(id) { const s = this.sessions.get(id); if (!s || !s.automation) return { moving: false, target: null }; s.automation.stopMove('Hareket durduruldu.'); return { moving: false, target: null }; }
  getLogs(id, limit = 100) { const s = this.sessions.get(id); return s ? s.logs.slice(-Math.min(Math.max(Number(limit) || 100, 1), MAX_LOGS)) : []; }
  removeBot(id) { if (!this.sessions.has(id)) return; this.stopBot(id, { reason: 'Bot silindi', status: 'stopped' }); this.sessions.delete(id); }
  shutdownAll() { for (const id of this.sessions.keys()) { try { this.stopBot(id, { reason: 'Sunucu kapatiliyor', status: 'stopped' }); } catch {} } }
  getSnapshot(row) {
    const s = this.sessions.get(row.id), a = s && s.automation;
    return { id: row.id, name: row.name, host: row.host, port: Number(row.port), mcUsername: row.mc_username, version: row.version, authType: row.auth_type, autoReconnect: Number(row.auto_reconnect) === 1, config: normalizeConfig(parseCfg(row.config_json)), status: s ? s.status : row.status, lastError: s ? s.lastError : null, reconnectAttempts: s ? s.reconnectAttempts : 0, uptimeSeconds: this.upSec(s), stats: s ? s.stats : emptyStats(), moving: Boolean(a && a.moving), moveTarget: (a && a.moveTarget) || null, createdAt: row.created_at, updatedAt: row.updated_at };
  }
}
module.exports = BotManager;
