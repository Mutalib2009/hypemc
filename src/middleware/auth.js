'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { get } = require('../db');

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

let cachedSecret = process.env.JWT_SECRET && process.env.JWT_SECRET.trim();
if (!cachedSecret) {
  cachedSecret = crypto.randomBytes(48).toString('hex');
  console.warn(
    '[Auth] UYARI: JWT_SECRET ayarli degil! Gecici anahtar uretildi (restart sonrasi oturumlar kapanir).'
  );
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role
    },
    cachedSecret,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function verifyToken(token) {
  return jwt.verify(token, cachedSecret);
}

function extractBearerToken(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const parts = headerValue.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return null;
  return parts[1].trim() || null;
}

function requireAuth(req, res, next) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return res.status(401).json({ error: 'Oturum anahtari (Bearer token) eksik' });
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    return res.status(401).json({ error: 'Gecersiz veya suresi dolmus oturum' });
  }

  const user = get(
    'SELECT id, username, email, role, max_bots, created_at, last_login_at FROM users WHERE id = ?',
    [payload.sub]
  );

  if (!user) {
    return res.status(401).json({ error: 'Kullanici bulunamadi' });
  }

  req.user = user;
  next();
}

module.exports = {
  signToken,
  verifyToken,
  extractBearerToken,
  requireAuth
};
