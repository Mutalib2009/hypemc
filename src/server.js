'use strict';

const path = require('path');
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
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

app.use(express.json({ limit: '100kb' }));

// Web panel statik dosyalari (public/index.html, styles.css, app.js)
app.use(express.static(PUBLIC_DIR));

app.get('/api/status', (req, res) => {
  res.json({
    name: 'HypeMC Panel',
    status: 'ok',
    step: 4,
    ui: 'ready',
    db: 'ready',
    botManager: 'ready',
    node: process.version,
    uptimeSeconds: Math.floor(process.uptime())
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
io.on('connection', (socket) => {
  const userRoom = `user:${socket.user.id}`;
  socket.join(userRoom);
  console.log(`[Socket] Baglandi: ${socket.user.username} (${socket.id})`);

  socket.on('bot:chat', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      const botId = payload && typeof payload.botId === 'string' ? payload.botId : '';
      const message = payload && typeof payload.message === 'string' ? payload.message : '';
      const bot = get('SELECT id FROM bots WHERE id = ? AND user_id = ?', [botId, socket.user.id]);
      if (!bot) {
        return reply({ ok: false, error: 'Bot bulunamadi.' });
      }
      const result = botManager.sendChat(bot.id, message);
      return reply({ ok: true, ...result });
    } catch (err) {
      return reply({
        ok: false,
        error: err && err.message ? err.message : 'Mesaj gonderilemedi.'
      });
    }
  });

  socket.on('disconnect', () => {
    console.log(`[Socket] Ayrildi: ${socket.user.username} (${socket.id})`);
  });
});

// Express 5 uyumlu SPA yedek yonlendiricisi (API ve dosya uzantilari disindaki GET istekleri)
app.use((req, res, next) => {
  if (
    req.method === 'GET' &&
    req.path !== '/api' &&
    !req.path.startsWith('/api/') &&
    !req.path.startsWith('/socket.io/') &&
    !path.extname(req.path)
  ) {
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'), (err) => {
      if (!err) return;
      if (res.headersSent) return next(err);
      if (err.code === 'ENOENT') {
        return res.status(404).json({ error: 'public/index.html bulunamadi' });
      }
      return next(err);
    });
  }
  return next();
});

// Bozuk JSON isteklerini yakala
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Gecersiz JSON formati' });
  }
  console.error('[Sunucu Hatasi]:', err);
  return res.status(500).json({ error: 'Beklenmeyen sunucu hatasi' });
});

// Express 5 uyumlu genel 404 yakalayici
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint bulunamadi' });
});

let isShuttingDown = false;

async function start() {
  await initDb();
  botManager.resetAllStatusesOnBoot();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[HypeMC Panel] Port ${PORT} uzerinde calisiyor (Adim 4)`);
  });
}

function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[HypeMC Panel] ${signal} alindi, botlar kapatiliyor ve veritabani kaydediliyor...`);

  const forceTimer = setTimeout(() => process.exit(1), 5000);
  if (typeof forceTimer.unref === 'function') forceTimer.unref();

  try {
    botManager.shutdownAll();
  } catch (err) {
    console.error('[Shutdown Bot Hatasi]:', err);
  }

  try {
    closeDb();
  } catch (err) {
    console.error('[Shutdown DB Hatasi]:', err);
  }

  io.close();
  server.close(() => process.exit(0));
}

process.on('unhandledRejection', (err) => {
  console.error('[UnhandledRejection]:', err);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  console.error('[HypeMC Panel] Baslatma hatasi:', err);
  process.exit(1);
});
