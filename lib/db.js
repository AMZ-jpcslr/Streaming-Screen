"use strict";
// SQLite storage (Node 22 built-in). One file in DATA_DIR; on Railway put
// DATA_DIR on a Volume so accounts, scenes and images survive deploys.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// node:sqlite prints an ExperimentalWarning once; keep logs readable.
const originalEmit = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  if (String(warning).includes("SQLite")) return;
  return originalEmit.call(process, warning, ...args);
};
const { DatabaseSync } = require("node:sqlite");
process.emitWarning = originalEmit;

const EMPTY_SCENE = { version: 1, width: 1920, height: 1080, modules: [] };

function newOverlayKey() {
  return crypto.randomBytes(24).toString("base64url");
}

function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "streaming-screen.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      yt_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS scenes (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      overlay_key TEXT NOT NULL UNIQUE,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS yt_tokens (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      refresh_enc TEXT NOT NULL,
      channel_title TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const q = {
    userBySub: db.prepare("SELECT * FROM users WHERE google_sub = ?"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare(
      "INSERT INTO users (google_sub, email, name) VALUES (?, ?, ?)",
    ),
    updateUser: db.prepare("UPDATE users SET email = ?, name = ? WHERE id = ?"),
    setYtEnabled: db.prepare("UPDATE users SET yt_enabled = ? WHERE id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
    sceneByUser: db.prepare("SELECT * FROM scenes WHERE user_id = ?"),
    sceneByKey: db.prepare("SELECT * FROM scenes WHERE overlay_key = ?"),
    insertScene: db.prepare(
      "INSERT INTO scenes (user_id, data, overlay_key) VALUES (?, ?, ?)",
    ),
    saveScene: db.prepare(
      "UPDATE scenes SET data = ?, updated_at = datetime('now') WHERE user_id = ?",
    ),
    rotateKey: db.prepare(
      "UPDATE scenes SET overlay_key = ? WHERE user_id = ?",
    ),
    tokenByUser: db.prepare("SELECT * FROM yt_tokens WHERE user_id = ?"),
    upsertToken: db.prepare(`
      INSERT INTO yt_tokens (user_id, refresh_enc, channel_title) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET refresh_enc = excluded.refresh_enc,
        channel_title = excluded.channel_title, updated_at = datetime('now')`),
    deleteToken: db.prepare("DELETE FROM yt_tokens WHERE user_id = ?"),
  };

  return {
    raw: db,
    close: () => db.close(),
    upsertUser({ sub, email = "", name = "" }) {
      const found = q.userBySub.get(sub);
      if (found) {
        q.updateUser.run(email, name, found.id);
        return q.userById.get(found.id);
      }
      const { lastInsertRowid } = q.insertUser.run(sub, email, name);
      return q.userById.get(Number(lastInsertRowid));
    },
    userById: (id) => q.userById.get(id),
    setYtEnabled: (id, on) => q.setYtEnabled.run(on ? 1 : 0, id),
    deleteUser: (id) => q.deleteUser.run(id),
    // Every user owns exactly one scene for now; created lazily.
    sceneFor(userId, initial = EMPTY_SCENE) {
      let row = q.sceneByUser.get(userId);
      if (!row) {
        q.insertScene.run(userId, JSON.stringify(initial), newOverlayKey());
        row = q.sceneByUser.get(userId);
      }
      return { ...row, scene: JSON.parse(row.data) };
    },
    sceneByKey(key) {
      const row = q.sceneByKey.get(key);
      return row ? { ...row, scene: JSON.parse(row.data) } : null;
    },
    saveScene: (userId, scene) => q.saveScene.run(JSON.stringify(scene), userId),
    rotateOverlayKey(userId) {
      const key = newOverlayKey();
      q.rotateKey.run(key, userId);
      return key;
    },
    tokenFor: (userId) => q.tokenByUser.get(userId),
    saveToken: (userId, enc, channelTitle = "") =>
      q.upsertToken.run(userId, enc, channelTitle),
    deleteToken: (userId) => q.deleteToken.run(userId),
  };
}

module.exports = { openDb, EMPTY_SCENE };
