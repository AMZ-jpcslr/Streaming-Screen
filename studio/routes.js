"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const multer = require("multer");
const { validate } = require("./schema");

const MAX_IMAGES_PER_USER = 200;
const KEY_RE = /^[\w-]{32}$/;

module.exports = function mountStudio(app, { db, hub, requireUser, dataDir, features = { youtube: true } }) {
  const imageRoot = path.join(dataDir, "images");
  fs.mkdirSync(imageRoot, { recursive: true });
  const userImageDir = (uid) => path.join(imageRoot, String(Number(uid)));

  for (const file of ["schema.js", "render.js", "colorpicker.js", "editor.js", "obs.js", "editor.css", "overlay.js", "templates.js"]) {
    app.get(`/studio-assets/${file}`, (_, res) => res.sendFile(path.join(__dirname, file)));
  }
  const imageHeaders = { immutable: true, maxAge: "1y", setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff") };
  // Image URLs contain a random UUID so they are safe to serve publicly to OBS.
  app.use("/uploads/u", express.static(imageRoot, imageHeaders));

  // The new studio (v2) is the main editor now; the old one stays at
  // /studio/legacy (YouTube linking still lives there), and /studio forwards.
  app.get("/studio/legacy", requireUser, (_, res) => res.sendFile(path.join(__dirname, "editor.html")));
  app.get("/studio", (req, res) => {
    const q = req.originalUrl.indexOf("?");
    res.redirect(q >= 0 && /[?&]youtube=/.test(req.originalUrl) ? "/studio/legacy" + req.originalUrl.slice(q) : "/v2");
  });
  app.get("/overlay", (_, res) => res.sendFile(path.join(__dirname, "overlay-moved.html")));
  app.get("/overlay/:key", (req, res) => {
    if (!KEY_RE.test(req.params.key)) return res.status(404).end();
    res.sendFile(path.join(__dirname, "overlay.html"));
  });

  const overlayPath = (key) => `/overlay/${key}`;
  const MAX_SCENES = 20;
  const summary = (row) => ({
    id: row.id,
    name: row.name,
    overlayPath: overlayPath(row.overlay_key),
    modules: row.scene.modules.length,
    updatedAt: row.updated_at,
  });
  const cleanName = (v) => (typeof v === "string" ? v.trim().slice(0, 40) : "");
  function ownScene(req, res, next) {
    const row = /^\d{1,12}$/.test(req.params.id) ? db.scene(req.user.id, req.params.id) : null;
    if (!row) return res.status(404).json({ error: "シーンが見つかりません" });
    req.sceneRow = row;
    next();
  }
  function saveRow(req, res, row) {
    try {
      validate(req.body);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    db.saveScene(req.user.id, row.id, req.body);
    hub.publish(req.user.id, "scene", req.body, row.id);
    res.json({ ok: true, overlays: hub.count(req.user.id, row.id) });
  }
  function rotate(req, res, row) {
    const key = db.rotateOverlayKey(req.user.id, row.id);
    hub.disconnect(req.user.id, row.id);
    res.json({ overlayPath: overlayPath(key) });
  }

  app.get("/api/scenes", requireUser, (req, res) => {
    const rows = db.listScenes(req.user.id);
    res.set("Cache-Control", "no-store").json({ scenes: rows.map(summary), max: MAX_SCENES });
  });
  app.post("/api/scenes", requireUser, express.json({ limit: "512kb" }), (req, res) => {
    db.listScenes(req.user.id);
    if (db.countScenes(req.user.id) >= MAX_SCENES) return res.status(400).json({ error: `シーンは${MAX_SCENES}個までです` });
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: "シーン名を入力してください" });
    let scene = { version: 1, width: 1920, height: 1080, modules: [] };
    if (req.body?.scene !== undefined) {
      try {
        scene = validate(req.body.scene);
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }
    res.json(summary(db.createScene(req.user.id, name, scene)));
  });
  app.put("/api/scenes/order", requireUser, express.json(), (req, res) => {
    const ids = req.body?.ids;
    const own = db.listScenes(req.user.id).map((r) => r.id);
    if (!Array.isArray(ids) || ids.length !== own.length || ids.some((id) => !own.includes(id)) || new Set(ids).size !== ids.length)
      return res.status(400).json({ error: "並び順が不正です" });
    db.reorderScenes(req.user.id, ids);
    res.json({ ok: true });
  });
  app.get("/api/scenes/:id", requireUser, ownScene, (req, res) => {
    const row = req.sceneRow;
    res.set("Cache-Control", "no-store").json({ ...summary(row), scene: validate(row.scene), isNew: row.scene.modules.length === 0 });
  });
  app.put("/api/scenes/:id", requireUser, ownScene, express.json({ limit: "512kb" }), (req, res) => saveRow(req, res, req.sceneRow));
  app.patch("/api/scenes/:id", requireUser, ownScene, express.json(), (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: "シーン名を入力してください" });
    db.renameScene(req.user.id, req.sceneRow.id, name);
    res.json({ ok: true, name });
  });
  app.delete("/api/scenes/:id", requireUser, ownScene, (req, res) => {
    if (db.countScenes(req.user.id) <= 1) return res.status(400).json({ error: "最後のシーンは削除できません" });
    hub.disconnect(req.user.id, req.sceneRow.id);
    db.deleteScene(req.user.id, req.sceneRow.id);
    res.json({ ok: true });
  });
  // Issue a new OBS URL; every overlay using the old one stops at once.
  app.post("/api/scenes/:id/rotate", requireUser, ownScene, (req, res) => rotate(req, res, req.sceneRow));

  // Single-scene API used by editors opened before the multi-scene release:
  // it always means the user's first scene.
  const firstScene = (req) => db.listScenes(req.user.id)[0];
  app.get("/api/scene", requireUser, (req, res) => {
    const row = firstScene(req);
    res.set("Cache-Control", "no-store").json({ scene: validate(row.scene), overlayPath: overlayPath(row.overlay_key), isNew: row.scene.modules.length === 0 });
  });
  app.put("/api/scene", requireUser, express.json({ limit: "512kb" }), (req, res) => saveRow(req, res, firstScene(req)));
  app.post("/api/overlay-key/rotate", requireUser, (req, res) => rotate(req, res, firstScene(req)));

  function byKey(req, res, next) {
    const row = KEY_RE.test(req.params.key) ? db.sceneByKey(req.params.key) : null;
    if (!row) return res.status(404).json({ error: "このOBS用URLは無効です" });
    req.sceneRow = row;
    next();
  }
  app.get("/api/overlay/:key/scene", byKey, (req, res) => {
    res.set("Cache-Control", "no-store").json(req.sceneRow.scene);
  });
  app.get("/api/overlay/:key/events", byKey, (req, res) => {
    hub.attach(req.sceneRow.user_id, req, res, [["scene", req.sceneRow.scene]], req.sceneRow.id);
  });

  // Lets streamers check how chat and alerts look in OBS without going live.
  if (features.youtube) app.post("/api/test-event", requireUser, express.json(), (req, res) => {
    const kind = req.body?.kind === "toast" ? "toast" : "chat";
    const samples = {
      chat: { kind: "chat", id: crypto.randomUUID(), name: "テスト視聴者", text: "こんばんは！配信楽しみにしてました", role: ["", "member", "mod"][Math.floor(Math.random() * 3)] },
      toast: { kind: "toast", type: "superchat", title: "SUPER CHAT", name: "テスト視聴者", amount: "¥500", text: "いつも応援しています！", ms: 8000 },
    };
    hub.publish(req.user.id, "yt", samples[kind]);
    res.json({ ok: true, overlays: hub.count(req.user.id) });
  });

  // Uploads nobody uses any more (replaced 立ち絵, deleted parts...) are
  // removed, so the per-user limit only counts files that are in use. A file
  // younger than GRACE_MS is kept: the editor may not have saved it yet.
  const GRACE_MS = 30 * 60 * 1000;
  function usedFiles(uid) {
    const used = new Set();
    const re = new RegExp(`/uploads/u/${Number(uid)}/([\\w-]+\\.(?:png|jpg|gif|webp|webm|mp4))`, "g");
    const tables = ["v2_brands", "v2_shows", "user_scenes", "scenes"];
    for (const t of tables) {
      let rows = [];
      try {
        rows = db.raw.prepare(`SELECT data FROM ${t} WHERE user_id = ?`).all(Number(uid));
      } catch {
        continue; // table not created in this deployment
      }
      for (const { data } of rows) for (const m of String(data).matchAll(re)) used.add(m[1]);
    }
    return used;
  }
  function cleanUnused(uid, now = Date.now()) {
    const dir = userImageDir(uid);
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      return 0;
    }
    const used = usedFiles(uid);
    let removed = 0;
    for (const name of names) {
      if (used.has(name)) continue;
      const file = path.join(dir, name);
      try {
        if (now - fs.statSync(file).mtimeMs < GRACE_MS) continue;
        fs.rmSync(file, { force: true });
        removed += 1;
      } catch {
        /* already gone */
      }
    }
    return removed;
  }

  // Images up to 10MB; short looping videos (WebM / MP4) for own parts up to 30MB.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });
  app.post("/api/images", requireUser, upload.single("image"), (req, res) => {
    const b = req.file?.buffer;
    let ext;
    if (b?.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ext = "png";
    else if (b?.[0] === 255 && b?.[1] === 216 && b?.[2] === 255) ext = "jpg";
    else if (/^GIF8[79]a$/.test(b?.subarray(0, 6).toString())) ext = "gif";
    else if (b?.subarray(0, 4).toString() === "RIFF" && b?.subarray(8, 12).toString() === "WEBP") ext = "webp";
    else if (b?.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) ext = "webm";
    else if (b?.subarray(4, 8).toString() === "ftyp") {
      // ftyp is shared by MP4, MOV and iPhone photos (HEIC/AVIF): only real MP4 brands pass.
      const brand = b.subarray(8, 12).toString();
      if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif|avis)$/.test(brand))
        return res.status(400).json({ error: "HEIC / AVIF 画像は使えません。PNG か JPEG に書き出してからアップロードしてください" });
      if (/^(isom|iso[2-9]|mp41|mp42|avc1|dash|M4V |mmp4|f4v )$/.test(brand)) ext = "mp4";
    }
    if (!ext) return res.status(400).json({ error: "PNG / JPEG / GIF / WebP 画像、または WebM / MP4 動画を選択してください" });
    if (!["webm", "mp4"].includes(ext) && b.length > 10 * 1024 * 1024) return res.status(400).json({ error: "画像は10MBまでです" });
    const dir = userImageDir(req.user.id);
    try {
      fs.mkdirSync(dir, { recursive: true });
      cleanUnused(req.user.id);
      if (fs.readdirSync(dir).length >= MAX_IMAGES_PER_USER)
        return res.status(400).json({ error: `使っている画像・動画が${MAX_IMAGES_PER_USER}個に達しました。マイパーツの使っていない素材を削除してください` });
      const name = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(dir, name), b);
      res.json({ url: `/uploads/u/${Number(req.user.id)}/${name}` });
    } catch {
      res.status(500).json({ error: "画像を保存できませんでした" });
    }
  });

  app.use(["/api/scene", "/api/scenes", "/api/images"], (err, req, res, next) => {
    res.status(err.status || (err instanceof multer.MulterError ? 400 : 500)).json({
      error: err.code === "LIMIT_FILE_SIZE" ? "ファイルが大きすぎます（画像は10MB・動画は30MBまで）" : "データを処理できませんでした",
    });
  });

  return {
    cleanUnused,
    removeUserImages: (uid) => fs.rmSync(userImageDir(uid), { recursive: true, force: true }),
  };
};
