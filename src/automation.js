'use strict';

const BAD_FOOD = new Set([
  'rotten_flesh', 'spider_eye', 'pufferfish',
  'poisonous_potato', 'chorus_fruit', 'suspicious_stew'
]);
const SAFE_FOOD = new Set([
  'golden_carrot', 'cooked_beef', 'cooked_porkchop', 'cooked_mutton',
  'cooked_salmon', 'cooked_chicken', 'cooked_cod', 'cooked_rabbit',
  'baked_potato', 'bread', 'pumpkin_pie', 'apple', 'carrot',
  'melon_slice', 'sweet_berries', 'glow_berries', 'cookie', 'potato',
  'beetroot', 'mushroom_stew', 'beetroot_soup', 'rabbit_stew'
]);

function clampInt(v, min, max, def) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const afk = src.antiAfk && typeof src.antiAfk === 'object' ? src.antiAfk : {};
  const eat = src.autoEat && typeof src.autoEat === 'object' ? src.autoEat : {};
  const chat = src.autoChat && typeof src.autoChat === 'object' ? src.autoChat : {};
  const grd = src.autoGuard && typeof src.autoGuard === 'object' ? src.autoGuard : {};

  let rawMsgs = Array.isArray(chat.messages)
    ? chat.messages
    : (typeof chat.messages === 'string' ? chat.messages.split('\n') : []);
  const messages = rawMsgs
    .map((m) => String(m || '').trim().slice(0, 256))
    .filter(Boolean)
    .slice(0, 10);

  return {
    antiAfk: {
      enabled: Boolean(afk.enabled),
      intervalSec: clampInt(afk.intervalSec, 5, 300, 30),
      jump: afk.jump !== undefined ? Boolean(afk.jump) : true,
      rotate: afk.rotate !== undefined ? Boolean(afk.rotate) : true,
      sneak: Boolean(afk.sneak),
      swing: Boolean(afk.swing)
    },
    autoEat: {
      enabled: Boolean(eat.enabled),
      minFood: clampInt(eat.minFood, 1, 19, 14)
    },
    autoChat: {
      enabled: Boolean(chat.enabled),
      intervalSec: clampInt(chat.intervalSec, 10, 3600, 60),
      messages,
      order: chat.order === 'random' ? 'random' : 'sequential'
    },
    autoGuard: {
      autoRespawn: grd.autoRespawn !== undefined ? Boolean(grd.autoRespawn) : true,
      lowHealthDisconnect: Boolean(grd.lowHealthDisconnect),
      minHealth: clampInt(grd.minHealth, 1, 19, 6)
    }
  };
}

class BotAutomation {
  constructor(bot, rawConfig, hooks = {}) {
    this.bot = bot;
    this.hooks = hooks;
    this.config = normalizeConfig(rawConfig);
    this.active = false;
    this.eating = false;
    this.moving = false;
    this.moveTarget = null;
    this.chatIdx = 0;
    this.lastEatTry = 0;
    this.lastNoFoodLog = 0;
    this.lowHpFired = false;
    this.timers = { afk: null, chat: null, eat: null, move: null };
    this.subTimers = new Set();
    this._onHealth = () => this.onHealth();
    this._onDeath = () => this.onDeath();
  }

  log(level, text) {
    if (typeof this.hooks.log === 'function') this.hooks.log(level, text);
  }

  later(fn, ms) {
    const t = setTimeout(() => {
      this.subTimers.delete(t);
      if (this.active) fn();
    }, ms);
    this.subTimers.add(t);
    return t;
  }

  clearLoopTimers() {
    ['afk', 'chat', 'eat'].forEach((k) => {
      if (this.timers[k]) { clearInterval(this.timers[k]); this.timers[k] = null; }
    });
    this.subTimers.forEach((t) => clearTimeout(t));
    this.subTimers.clear();
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.bot.on('health', this._onHealth);
    this.bot.on('death', this._onDeath);
    this.applyConfig(this.config);
  }

  applyConfig(rawConfig) {
    this.config = normalizeConfig(rawConfig);
    this.clearLoopTimers();
    this.chatIdx = 0;
    if (!this.active) return this.config;

    if (this.config.antiAfk.enabled) {
      this.timers.afk = setInterval(() => this.tickAfk(), this.config.antiAfk.intervalSec * 1000);
    }
    if (this.config.autoChat.enabled && this.config.autoChat.messages.length > 0) {
      this.timers.chat = setInterval(() => this.tickChat(), this.config.autoChat.intervalSec * 1000);
    }
    if (this.config.autoEat.enabled) {
      this.timers.eat = setInterval(() => this.checkEat(), 4000);
      this.later(() => this.checkEat(), 1500);
    }
    return this.config;
  }

  tickAfk() {
    const b = this.bot;
    if (!this.active || this.eating || this.moving || !b.entity) return;
    const cfg = this.config.antiAfk;
    try {
      if (cfg.rotate && typeof b.look === 'function') {
        const yaw = (b.entity.yaw || 0) + (Math.random() - 0.5) * 0.9;
        const pitch = Math.max(-0.4, Math.min(0.4, (Math.random() - 0.5) * 0.5));
        Promise.resolve(b.look(yaw, pitch, true)).catch(() => {});
      }
      if (cfg.jump && typeof b.setControlState === 'function') {
        b.setControlState('jump', true);
        this.later(() => { if (!this.moving) b.setControlState('jump', false); }, 300);
      }
      if (cfg.sneak && typeof b.setControlState === 'function') {
        b.setControlState('sneak', true);
        this.later(() => b.setControlState('sneak', false), 500);
      }
      if (cfg.swing && typeof b.swingArm === 'function') b.swingArm('right');
    } catch {}
  }

  tickChat() {
    if (!this.active) return;
    const { messages, order } = this.config.autoChat;
    if (!messages.length) return;
    const idx = order === 'random'
      ? Math.floor(Math.random() * messages.length)
      : (this.chatIdx++ % messages.length);
    const msg = messages[idx];
    try {
      this.bot.chat(msg);
      this.log('outgoing', `[Oto] ${msg}`);
    } catch (err) {
      this.log('warn', `Oto-mesaj hatasi: ${err.message}`);
    }
  }

  findFood() {
    const items = this.bot.inventory && typeof this.bot.inventory.items === 'function'
      ? this.bot.inventory.items() : [];
    const foods = this.bot.registry && this.bot.registry.foodsByName;
    let best = null;
    let bestPts = -1;
    for (const item of items) {
      if (!item || typeof item.name !== 'string' || BAD_FOOD.has(item.name)) continue;
      const meta = foods && foods[item.name];
      if (!meta && !SAFE_FOOD.has(item.name)) continue;
      const pts = meta && typeof meta.foodPoints === 'number' ? meta.foodPoints : 4;
      if (pts > bestPts) { best = item; bestPts = pts; }
    }
    return best;
  }

  async checkEat() {
    const b = this.bot;
    if (!this.active || this.eating || !this.config.autoEat.enabled) return;
    if (typeof b.food !== 'number' || b.food > this.config.autoEat.minFood) return;
    if (Date.now() - this.lastEatTry < 3000) return;

    const food = this.findFood();
    if (!food) {
      if (Date.now() - this.lastNoFoodLog > 30000) {
        this.lastNoFoodLog = Date.now();
        this.log('warn', 'Oto-yemek: Envanterde guvenli yemek bulunamadi.');
      }
      return;
    }

    this.eating = true;
    this.lastEatTry = Date.now();
    try {
      await b.equip(food, 'hand');
      if (!this.active) return;
      await b.consume();
      if (this.active) this.log('system', `Oto-yemek yendi: ${food.name}`);
    } catch (err) {
      if (this.active) this.log('warn', `Oto-yemek hatasi: ${err.message}`);
    } finally {
      this.eating = false;
    }
  }

  onHealth() {
    const b = this.bot;
    const grd = this.config.autoGuard;
    if (
      grd.lowHealthDisconnect && !this.lowHpFired &&
      typeof b.health === 'number' && b.health > 0 && b.health <= grd.minHealth
    ) {
      this.lowHpFired = true;
      const reason = `Dusuk can korumasi (${b.health.toFixed(1)} <= ${grd.minHealth})`;
      this.log('warn', reason);
      if (typeof this.hooks.onLowHealthStop === 'function') this.hooks.onLowHealthStop(reason);
      return;
    }
    if (this.config.autoEat.enabled) this.checkEat();
  }

  onDeath() {
    this.stopMove('Bot oldu');
    this.log('warn', 'Bot oldu.');
    if (this.config.autoGuard.autoRespawn) {
      this.later(() => {
        try {
          if (typeof this.bot.respawn === 'function') {
            this.bot.respawn();
            this.lowHpFired = false;
            this.log('system', 'Otomatik yeniden doguldu.');
          }
        } catch (err) {
          this.log('warn', `Respawn hatasi: ${err.message}`);
        }
      }, 1200);
    }
  }

  moveTo(targetX, targetZ) {
    const x = Number(targetX);
    const z = Number(targetZ);
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Gecerli X ve Z girin.');
    if (!this.active || !this.bot.entity) throw new Error('Bot cevrimici degil.');

    this.stopMove();
    this.moving = true;
    this.moveTarget = { x, z };
    const started = Date.now();
    let lastDist = Infinity;
    let stuckTicks = 0;

    this.log('system', `Hedefe gidiliyor: X=${x}, Z=${z}`);
    if (typeof this.hooks.onMoveState === 'function') {
      this.hooks.onMoveState({ moving: true, target: this.moveTarget });
    }

    this.timers.move = setInterval(() => {
      if (!this.active || !this.bot.entity) return this.stopMove();
      const pos = this.bot.entity.position;
      const dx = x - pos.x;
      const dz = z - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 1.5) return this.stopMove('Hedefe ulasildi.');
      if (Date.now() - started > 30000) return this.stopMove('Hareket zaman asimina ugradi.');

      const yaw = Math.atan2(-dx, -dz);
      Promise.resolve(this.bot.look(yaw, 0, true)).catch(() => {});
      this.bot.setControlState('forward', true);
      if (Math.abs(lastDist - dist) < 0.08) {
        stuckTicks += 1;
        this.bot.setControlState('jump', stuckTicks >= 2);
      } else {
        stuckTicks = 0;
        this.bot.setControlState('jump', false);
      }
      lastDist = dist;
    }, 250);
  }

  stopMove(reason = null) {
    if (this.timers.move) { clearInterval(this.timers.move); this.timers.move = null; }
    const wasMoving = this.moving;
    this.moving = false;
    this.moveTarget = null;
    try {
      if (typeof this.bot.setControlState === 'function') {
        this.bot.setControlState('forward', false);
        this.bot.setControlState('jump', false);
      }
    } catch {}
    if (wasMoving) {
      if (reason) this.log('system', reason);
      if (typeof this.hooks.onMoveState === 'function') {
        this.hooks.onMoveState({ moving: false, target: null, reason });
      }
    }
  }

  stop() {
    this.active = false;
    this.clearLoopTimers();
    this.stopMove();
    try { this.bot.removeListener('health', this._onHealth); } catch {}
    try { this.bot.removeListener('death', this._onDeath); } catch {}
  }
}

module.exports = { BotAutomation, normalizeConfig };
