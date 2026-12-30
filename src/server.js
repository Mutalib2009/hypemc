'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

app.get('/', (req, res) => {
  res.json({
    name: 'HypeMC Panel',
    status: 'ok',
    step: 1,
    node: process.version,
    uptimeSeconds: Math.floor(process.uptime())
  });
});

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true });
});

io.on('connection', (socket) => {
  console.log('[Socket] Baglandi:', socket.id);
  socket.on('disconnect', () => {
    console.log('[Socket] Ayrildi:', socket.id);
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint bulunamadi' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[HypeMC Panel] Port ${PORT} uzerinde calisiyor`);
});
