'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { initDb, get, closeDb } = require('./db');
const { verifyToken, extractBearerToken } = require('./middleware/auth');
const authRoutes = require('./routes/auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '100kb' }));

app.get('/', (req, res) => {
  res.json({
    name: 'HypeMC Panel',
    status: 'ok',
    step: 2,
    db: 'ready',
    node: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    endpoints: [
      'GET /health',
      'POST /api/auth/register',
      'POST /api/auth/login',
      'GET /api/auth/me'
    ]
  });
});

app.get('/health', (req, res) => {
  const userCountRow = get('SELECT COUNT(*) AS total FROM users');
  res.status(200).json({
    ok: true,
    db: true,
    users: Number(userCountRow?.total || 0)
  });
});

app.use('/api/auth', authRoutes);

// Socket.IO JWT dogrulama (Adim 4 canli konsol icin hazir)
io.use((socket, next) => {
  const authToken = socket.handshake.auth && socket.handshake.auth.token;
  const headerToken = extractBearerToken(socket.handshake.headers && socket.handshake.headers.authorization);
  const token = authToken || headerToken;

  if (!token) {
    return next(new Error('UNAUTHORIZED'));
  }

  try {
    const payload = verifyToken(token);
    const user = get(
      'SELECT id, username, role FROM users WHERE id = ?',
      [payload.sub]
    );
    if (!user) return next(new Error('UNAUTHORIZED'));
    socket.user = user;
    return next();
  } catch (err) {
    return next(new Error('UNAUTHORIZED'));
  }
});

io.on('connection', (socket) => {
  console.log(`[Socket] Baglandi: ${socket.user.username} (${socket.id})`);
  socket.on('disconnect', () => {
    console.log(`[Socket] Ayrildi: ${socket.user.username} (${socket.id})`);
  });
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

async function start() {
  await initDb();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[HypeMC Panel] Port ${PORT} uzerinde calisiyor (Adim 2)`);
  });
}

function shutdown(signal) {
  console.log(`[HypeMC Panel] ${signal} alindi, veritabani kaydediliyor...`);
  closeDb();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  console.error('[HypeMC Panel] Baslatma hatasi:', err);
  process.exit(1);
});
