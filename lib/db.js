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

function parse(row) {
  return row ? { ...row, scene: JSON.parse(row.data) } : null;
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
    -- Several scenes per user (waiting / main / ending ...), each with its own
    -- OBS URL. Replaces the one-scene-per-user "scenes" table, which is kept
    -- read-only so an older build can still start after a rollback.
    CREATE TABLE IF NOT EXISTS user_scenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      overlay_key TEXT NOT NULL UNIQUE,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS user_scenes_by_user ON user_scenes(user_id, position);
    CREATE TABLE IF NOT EXISTS yt_tokens (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      refresh_enc TEXT NOT NULL,
      channel_title TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // One-time copy of each user's single scene. The overlay key is kept, so OBS
  // browser sources already set up keep working without any change.
  db.exec(`
    INSERT INTO user_scenes (user_id, name, position, data, overlay_key, updated_at)
    SELECT s.user_id, 'メイン', 0, s.data, s.overlay_key, s.updated_at FROM scenes s
    WHERE NOT EXISTS (SELECT 1 FROM user_scenes u WHERE u.user_id = s.user_id)
      AND NOT EXISTS (SELECT 1 FROM user_scenes u WHERE u.overlay_key = s.overlay_key);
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
    scenesByUser: db.prepare("SELECT * FROM user_scenes WHERE user_id = ? ORDER BY position, id"),
    sceneById: db.prepare("SELECT * FROM user_scenes WHERE id = ? AND user_id = ?"),
    sceneByKey: db.prepare("SELECT * FROM user_scenes WHERE overlay_key = ?"),
    countScenes: db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS last FROM user_scenes WHERE user_id = ?"),
    insertScene: db.prepare(
      "INSERT INTO user_scenes (user_id, name, position, data, overlay_key) VALUES (?, ?, ?, ?, ?)",
    ),
    saveScene: db.prepare(
      "UPDATE user_scenes SET data = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?",
    ),
    renameScene: db.prepare("UPDATE user_scenes SET name = ? WHERE id = ? AND user_id = ?"),
    moveScene: db.prepare("UPDATE user_scenes SET position = ? WHERE id = ? AND user_id = ?"),
    deleteScene: db.prepare("DELETE FROM user_scenes WHERE id = ? AND user_id = ?"),
    rotateKey: db.prepare(
      "UPDATE user_scenes SET overlay_key = ? WHERE id = ? AND user_id = ?",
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
    // Scenes of a user in display order; the first one is created lazily.
    listScenes(userId) {
      let rows = q.scenesByUser.all(userId);
      if (!rows.length) {
        q.insertScene.run(userId, "メイン", 0, JSON.stringify(EMPTY_SCENE), newOverlayKey());
        rows = q.scenesByUser.all(userId);
      }
      return rows.map(parse);
    },
    countScenes: (userId) => q.countScenes.get(userId).n,
    scene: (userId, id) => parse(q.sceneById.get(Number(id), userId)),
    sceneByKey: (key) => parse(q.sceneByKey.get(key)),
    createScene(userId, name, scene = EMPTY_SCENE) {
      const { last } = q.countScenes.get(userId);
      const { lastInsertRowid } = q.insertScene.run(userId, name, last + 1, JSON.stringify(scene), newOverlayKey());
      return parse(q.sceneById.get(Number(lastInsertRowid), userId));
    },
    saveScene: (userId, id, scene) => q.saveScene.run(JSON.stringify(scene), Number(id), userId).changes > 0,
    renameScene: (userId, id, name) => q.renameScene.run(name, Number(id), userId).changes > 0,
    // ids: the user's scene ids in their new order.
    reorderScenes(userId, ids) {
      db.exec("BEGIN");
      try {
        ids.forEach((id, i) => q.moveScene.run(i, Number(id), userId));
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    deleteScene: (userId, id) => q.deleteScene.run(Number(id), userId).changes > 0,
    rotateOverlayKey(userId, id) {
      const key = newOverlayKey();
      return q.rotateKey.run(key, Number(id), userId).changes > 0 ? key : null;
    },
    tokenFor: (userId) => q.tokenByUser.get(userId),
    saveToken: (userId, enc, channelTitle = "") =>
      q.upsertToken.run(userId, enc, channelTitle),
    deleteToken: (userId) => q.deleteToken.run(userId),
  };
}

module.exports = { openDb, EMPTY_SCENE };
