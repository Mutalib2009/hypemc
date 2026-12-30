'use strict';

const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { get, run } = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    maxBots: user.max_bots,
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at || null
  };
}

function getDefaultMaxBots() {
  const parsed = Number(process.env.MAX_BOTS_PER_USER);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 3;
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const body = req.body || {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        error: 'Kullanici adi 3-20 karakter olmali ve yalnizca harf, rakam, _ icermelidir.'
      });
    }

    if (!EMAIL_REGEX.test(email) || email.length > 120) {
      return res.status(400).json({ error: 'Gecerli bir e-posta adresi girin.' });
    }

    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Sifre 6 ile 128 karakter arasinda olmalidir.' });
    }

    const existing = get(
      'SELECT id, username, email FROM users WHERE username = ? OR email = ?',
      [username, email]
    );
    if (existing) {
      return res.status(409).json({
        error: 'Bu kullanici adi veya e-posta zaten kayitli.'
      });
    }

    const countRow = get('SELECT COUNT(*) AS total FROM users');
    const isFirstUser = Number(countRow?.total || 0) === 0;
    const role = isFirstUser ? 'admin' : 'user';

    const id = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    const now = new Date().toISOString();
    const maxBots = getDefaultMaxBots();

    run(
      `INSERT INTO users (id, username, email, password_hash, role, max_bots, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, username, email, passwordHash, role, maxBots, now, now]
    );

    const user = get(
      'SELECT id, username, email, role, max_bots, created_at, last_login_at FROM users WHERE id = ?',
      [id]
    );

    const token = signToken(user);

    return res.status(201).json({
      message: 'Kayit basarili',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('[Auth Register Hatasi]:', err);
    return res.status(500).json({ error: 'Kayit sirasinda sunucu hatasi olustu.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const body = req.body || {};
    const rawIdentifier = body.identifier ?? body.email ?? body.username;
    const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Kullanici adi/e-posta ve sifre zorunludur.' });
    }

    const user = get(
      `SELECT id, username, email, password_hash, role, max_bots, created_at, last_login_at
       FROM users
       WHERE email = ? OR username = ?`,
      [identifier.toLowerCase(), identifier]
    );

    if (!user) {
      return res.status(401).json({ error: 'Kullanici bilgileri hatali.' });
    }

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      return res.status(401).json({ error: 'Kullanici bilgileri hatali.' });
    }

    const now = new Date().toISOString();
    run('UPDATE users SET last_login_at = ? WHERE id = ?', [now, user.id]);
    user.last_login_at = now;

    const token = signToken(user);

    return res.json({
      message: 'Giris basarili',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('[Auth Login Hatasi]:', err);
    return res.status(500).json({ error: 'Giris sirasinda sunucu hatasi olustu.' });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const botCountRow = get('SELECT COUNT(*) AS total FROM bots WHERE user_id = ?', [req.user.id]);
  return res.json({
    user: sanitizeUser(req.user),
    botCount: Number(botCountRow?.total || 0)
  });
});

module.exports = router;
