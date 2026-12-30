'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { initDb, get, closeDb } = require('./db');
const { verifyToken, extractBearerToken } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const BotManager = require('./botManager');
const createBotsRouter = require('./routes/bots');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || '*' }
});

const botManager = new BotManager(io);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '100kb' }));

app.get('/', (req, res) => {
  res.json({
    name: 'HypeMC Panel',
    status: 'ok',
    step: 3,
    db: 'ready',
    botManager: 'ready',
    node: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    endpoints: [
      'GET /health',
      'POST /api/auth/register',
      'POST /api/auth/login',
      'GET /api/auth/me',
      'GET /api/bots',
      'POST /api/bots',
      'GET /api/bots/:id',
      'PATCH /api/bots/:id',
      'DELETE /api/bots/:id',
      'POST /api/bots/:id/start',
      'POST /api/bots/:id/stop',
      'POST /api/bots/:id/restart',
      'POST /api/bots/:id/chat',
      'GET /api/bots/:id/logs'
    ]
  });
});

app.get('/health', (req, res) => {
  const userCountRow = get('SELECT COUNT(*) AS total FROM users');
  const botCountRow = get('SELECT COUNT(*) AS total FROM bots');
  let activeBots = 0;
  for (const session of botManager.sessions.values()) {
    if (
      session.status === 'starting' ||
      session.status === 'connecting' ||
      session.status === 'online' ||
      session.status === 'reconnecting'
    ) {
      activeBots += 1;
    }
  }

  res.status(200).json({
    ok: true,
    db: true,
    users: Number(userCountRow?.total || 0),
    bots: Number(botCountRow?.total || 0),
    activeBots
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/bots', createBotsRouter(botManager));

// Socket.IO JWT dogrulama
io.use((socket, next) => {
  const authToken = socket.handshake.auth && socket.handshake.auth.token;
  const headerToken = extractBearerToken(
    socket.handshake.headers && socket.handshake.headers.authorization
  );
  const token = authToken || headerToken;

  if (!token) {
    return next(new Error('UNAUTHORIZED'));
  }

  try {
    const payload = verifyToken(token);
    const user = get('SELECT id, username, role FROM users WHERE id = ?', [payload.sub]);
    if (!user) return next(new Error('UNAUTHORIZED'));
    socket.user = user;
    return next();
  } catch {
    return next(new Error('UNAUTHORIZED'));
  }
});

// Kullaniciya ozel odalar ve canli sohbet/komut dinleyicisi
io.on('connection', (socket)
