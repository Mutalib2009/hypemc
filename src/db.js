'use strict';

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'hypemc.sqlite');

let db = null;

function sanitizeParams(params = []) {
  return params.map((v) => (v === undefined ? null : v));
}

function saveDb() {
  if (!db) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = db.export();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_PATH);
}

async function initDb() {
  if (db) return db;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log(`[DB] Mevcut veritabani yuklendi: ${DB_PATH}`);
  } else {
    db = new SQL.Database();
    console.log(`[DB] Yeni veritabani olusturuldu: ${DB_PATH}`);
  }

  db.run('PRAGMA foreign_keys = ON;');

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      max_bots INTEGER NOT NULL DEFAULT 3,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 25565,
      mc_username TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT 'auto',
      auth_type TEXT NOT NULL DEFAULT 'offline',
      status TEXT NOT NULL DEFAULT 'stopped',
      auto_reconnect INTEGER NOT NULL DEFAULT 1,
      config_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  db.run('CREATE INDEX IF NOT EXISTS idx_bots_user_id ON bots(user_id);');

  saveDb();
  return db;
}

function getDb() {
  if (!db) {
    throw new Error('Veritabani henuz baslatilmadi. Once initDb() cagir.');
  }
  return db;
}

function get(sql, params = []) {
  const stmt = getDb().prepare(sql);
  try {
    if (params.length > 0) stmt.bind(sanitizeParams(params));
    if (stmt.step()) {
      return stmt.getAsObject();
    }
    return null;
  } finally {
    stmt.free();
  }
}

function all(sql, params = []) {
  const stmt = getDb().prepare(sql);
  const rows = [];
  try {
    if (params.length > 0) stmt.bind(sanitizeParams(params));
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function run(sql, params = []) {
  getDb().run(sql, sanitizeParams(params));
  saveDb();
}

function closeDb() {
  if (!db) return;
  try {
    saveDb();
  } finally {
    db.close();
    db = null;
  }
}

module.exports = {
  DATA_DIR,
  DB_PATH,
  initDb,
  saveDb,
  get,
  all,
  run,
  closeDb
};
