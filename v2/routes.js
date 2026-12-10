"use strict";
// v2 "show" based studio (preview of the redesign). Lives next to the current
// /studio: its own tables, pages under /v2 and one OBS URL per show at
// /overlay/show/:key that follows the live control desk.
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const M = require("./model");

const KEY_RE = /^[\w-]{32}$/;
const MAX_SHOWS = 30;
const SAMPLE_TITLE = "冬のバラード縛り歌枠";
const newKey = () => crypto.randomBytes(24).toString("base64url");

function openStore(raw) {
  raw.exec(`
    CREATE TABLE IF NOT EXISTS v2_brands (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS v2_shows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      live TEXT NOT NULL DEFAULT '{}',
      overlay_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS v2_shows_by_user ON v2_shows(user_id, id);
  `);
  // Earlier versions gave every new user a sample song show. Remove the ones
  // nobody touched (never saved, never used on the live desk); edited ones stay.
  raw
    .prepare("DELETE FROM v2_shows WHERE json_extract(data, '$.title') = ? AND updated_at = created_at AND live = ?")
    .run(SAMPLE_TITLE, JSON.stringify(M.defaultLive()));
  const q = {
    brand: raw.prepare("SELECT data FROM v2_brands WHERE user_id = ?"),
    saveBrand: raw.prepare(`INSERT INTO v2_brands (user_id, data) VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`),
    shows: raw.prepare("SELECT * FROM v2_shows WHERE user_id = ? ORDER BY id DESC"),
    show: raw.prepare("SELECT * FROM v2_shows WHERE id = ? AND user_id = ?"),
    byKey: raw.prepare("SELECT * FROM v2_shows WHERE overlay_key = ?"),
    count: raw.prepare("SELECT COUNT(*) AS n FROM v2_shows WHERE user_id = ?"),
    insert: raw.prepare("INSERT INTO v2_shows (user_id, data, live, overlay_key) VALUES (?, ?, ?, ?)"),
    save: raw.prepare("UPDATE v2_shows SET data = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"),
    saveLive: raw.prepare("UPDATE v2_shows SET live = ? WHERE id = ? AND user_id = ?"),
    del: raw.prepare("DELETE FROM v2_shows WHERE id = ? AND user_id = ?"),
    rotate: raw.prepare("UPDATE v2_shows SET overlay_key = ? WHERE id = ? AND user_id = ?"),
  };
  const parse = (row) => {
    if (!row) return null;
    const data = M.normalizeShow(JSON.parse(row.data));
    return { id: row.id, userId: row.user_id, key: row.overlay_key, data, live: M.normalizeLive(JSON.parse(row.live || "{}"), data), updatedAt: row.updated_at };
  };
  return {
    brand: (uid) => {
      const row = q.brand.get(uid);
      return row ? M.normalizeBrand(JSON.parse(row.data)) : null;
    },
    saveBrand: (uid, b) => q.saveBrand.run(uid, JSON.stringify(b)),
    shows: (uid) => q.shows.all(uid).map(parse),
    show: (uid, id) => parse(q.show.get(Number(id), uid)),
    byKey: (key) => parse(q.byKey.get(key)),
    count: (uid) => q.count.get(uid).n,
    create(uid, data, live = M.defaultLive()) {
      const { lastInsertRowid } = q.insert.run(uid, JSON.stringify(data), JSON.stringify(live), newKey());
      return parse(q.show.get(Number(lastInsertRowid), uid));
    },
    save: (uid, id, data) => q.save.run(JSON.stringify(data), Number(id), uid),
    saveLive: (uid, id, live) => q.saveLive.run(JSON.stringify(live), Number(id), uid),
    del: (uid, id) => q.del.run(Number(id), uid).changes > 0,
    rotate(uid, id) {
      const key = newKey();
      q.rotate.run(key, Number(id), uid);
      return key;
    },
  };
}

// A first-time user gets a brand; shows start empty (the home screen guides
// them to make their first one).
function seed(store, uid) {
  if (!store.brand(uid)) store.saveBrand(uid, M.defaultBrand());
}

module.exports = function mountV2(app, { db, hub, requireUser, currentUser, guest = false }) {
  const store = openStore(db.raw);
  const tag = (id) => `v2:${id}`;
  const dir = __dirname;

  for (const file of ["model.js", "render.js", "app.js", "app.css", "output.js", "colorpicker.css"])
    app.get(`/v2-assets/${file}`, (_, res) => res.sendFile(path.join(dir, file)));
  app.use("/v2-assets", express.static(path.join(dir, "assets"), { maxAge: "1d" }));

  // Preview deployments can let anyone try the studio with a throwaway
  // account (V2_GUEST=1). Off by default, so the real service is unaffected.
  if (guest) {
    app.get("/v2/guest", (req, res) => {
      if (!currentUser(req)) {
        const user = db.upsertUser({ sub: `guest:${crypto.randomUUID()}`, email: "", name: "ゲスト" });
        req.session.uid = user.id;
      }
      res.redirect("/v2");
    });
  }
  const page = (req, res, next) => {
    if (guest && !currentUser(req)) return res.redirect("/v2/guest");
    requireUser(req, res, next);
  };
  app.get(["/v2", "/v2/"], page, (_, res) => res.sendFile(path.join(dir, "app.html")));

  const out = (s) => ({ id: s.id, ...s.data, live: s.live, outputPath: `/overlay/show/${s.key}`, updatedAt: s.updatedAt });
  function own(req, res, next) {
    const s = /^\d{1,12}$/.test(req.params.id) ? store.show(req.user.id, req.params.id) : null;
    if (!s) return res.status(404).json({ error: "番組が見つかりません" });
    req.show = s;
    next();
  }
  const brandOf = (uid) => store.brand(uid) || M.defaultBrand();
  // Edits reach the OBS output and any open live desk (e.g. on the phone).
  const pushShow = (uid, s) => {
    hub.publish(uid, "v2show", { show: s.data, live: s.live }, tag(s.id));
    hub.publish(uid, "v2show", { show: s.data, live: s.live }, `${tag(s.id)}:desk`);
  };

  app.get("/api/v2/state", requireUser, (req, res) => {
    seed(store, req.user.id);
    res.set("Cache-Control", "no-store").json({ user: { name: req.user.name, guest: req.user.google_sub.startsWith("guest:") }, brand: brandOf(req.user.id), shows: store.shows(req.user.id).map(out), max: MAX_SHOWS });
  });
  app.put("/api/v2/brand", requireUser, express.json({ limit: "64kb" }), (req, res) => {
    const brand = M.normalizeBrand(req.body);
    store.saveBrand(req.user.id, brand);
    hub.publish(req.user.id, "v2brand", brand);
    res.json({ brand });
  });
  app.post("/api/v2/shows", requireUser, express.json({ limit: "64kb" }), (req, res) => {
    if (store.count(req.user.id) >= MAX_SHOWS) return res.status(400).json({ error: `番組は${MAX_SHOWS}個までです` });
    const src = req.body?.copyFrom ? store.show(req.user.id, req.body.copyFrom) : null;
    if (req.body?.copyFrom && !src) return res.status(404).json({ error: "複製元の番組が見つかりません" });
    const data = src ? { ...src.data, title: `${src.data.title}（コピー）` } : M.newShow(req.body || {}, brandOf(req.user.id));
    res.json(out(store.create(req.user.id, M.normalizeShow(data))));
  });
  app.put("/api/v2/shows/:id", requireUser, own, express.json({ limit: "128kb" }), (req, res) => {
    const data = M.normalizeShow(req.body);
    store.save(req.user.id, req.show.id, data);
    const s = store.show(req.user.id, req.show.id);
    pushShow(req.user.id, s);
    res.json(out(s));
  });
  app.delete("/api/v2/shows/:id", requireUser, own, (req, res) => {
    hub.disconnect(req.user.id, tag(req.show.id));
    store.del(req.user.id, req.show.id);
    res.json({ ok: true });
  });
  app.post("/api/v2/shows/:id/rotate", requireUser, own, (req, res) => {
    hub.disconnect(req.user.id, tag(req.show.id));
    res.json({ outputPath: `/overlay/show/${store.rotate(req.user.id, req.show.id)}` });
  });
  // Live desk: switch scene, next song, notice band, VTS expression, on air.
  app.post("/api/v2/shows/:id/live", requireUser, own, express.json(), (req, res) => {
    const prev = req.show.live;
    const body = req.body || {};
    const live = M.normalizeLive({ ...prev, ...body }, req.show.data);
    if (body.notice !== undefined && body.notice !== prev.notice) live.noticeId = Date.now();
    if (body.onAir === true && !prev.onAir) live.startedAt = Date.now();
    store.saveLive(req.user.id, req.show.id, live);
    hub.publish(req.user.id, "v2live", live, tag(req.show.id));
    hub.publish(req.user.id, "v2live", live, `${tag(req.show.id)}:desk`);
    res.json({ live, outputs: hub.count(req.user.id, tag(req.show.id)) });
  });
  // The desk (PC and phone) follows the same live state as the OBS output.
  app.get("/api/v2/shows/:id/events", requireUser, own, (req, res) => {
    hub.attach(req.user.id, req, res, [["v2live", req.show.live]], `${tag(req.show.id)}:desk`);
  });
  app.get("/api/v2/shows/:id/outputs", requireUser, own, (req, res) => {
    res.set("Cache-Control", "no-store").json({ outputs: hub.count(req.user.id, tag(req.show.id)) });
  });

  // OBS output: one URL per show.
  app.get("/overlay/show/:key", (req, res) => {
    if (!KEY_RE.test(req.params.key)) return res.status(404).end();
    res.sendFile(path.join(dir, "output.html"));
  });
  function byKey(req, res, next) {
    const s = KEY_RE.test(req.params.key) ? store.byKey(req.params.key) : null;
    if (!s) return res.status(404).json({ error: "このOBS用URLは無効です" });
    req.show = s;
    next();
  }
  const payload = (s) => ({ show: s.data, live: s.live, brand: brandOf(s.userId) });
  app.get("/api/v2/output/:key", byKey, (req, res) => res.set("Cache-Control", "no-store").json(payload(req.show)));
  app.get("/api/v2/output/:key/events", byKey, (req, res) => {
    hub.attach(req.show.userId, req, res, [["v2all", payload(req.show)]], tag(req.show.id));
  });

  // Broken JSON or a too-large body: answer in JSON so the app can show it.
  app.use(["/api/v2"], (err, _req, res, _next) => {
    res.status(err.status || 500).json({ error: err.type === "entity.too.large" ? "データが大きすぎます" : "データを処理できませんでした" });
  });

  return { store };
};
module.exports.openStore = openStore;
