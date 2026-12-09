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

  app.get("/studio", requireUser, (_, res) => res.sendFile(path.join(__dirname, "editor.html")));
  app.get("/overlay", (_, res) => res.sendFile(path.join(__dirname, "overlay-moved.html")));
  app.get("/overlay/:key", (req, res) => {
    if (!KEY_RE.test(req.params.key)) return res.status(404).end();
    res.sendFile(path.join(__dirname, "overlay.html"));
  });

  const overlayPath = (key) => `/overlay/${key}`;

  app.get("/api/scene", requireUser, (req, res) => {
    const row = db.sceneFor(req.user.id);
    res.set("Cache-Control", "no-store").json({ scene: validate(row.scene), overlayPath: overlayPath(row.overlay_key), isNew: row.scene.modules.length === 0 });
  });

  app.put("/api/scene", requireUser, express.json({ limit: "512kb" }), (req, res) => {
    try {
      validate(req.body);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    db.sceneFor(req.user.id);
    db.saveScene(req.user.id, req.body);
    hub.publish(req.user.id, "scene", req.body);
    res.json({ ok: true, overlays: hub.count(req.user.id) });
  });

  // Issue a new OBS URL; every overlay using the old one stops at once.
  app.post("/api/overlay-key/rotate", requireUser, (req, res) => {
    db.sceneFor(req.user.id);
    const key = db.rotateOverlayKey(req.user.id);
    hub.disconnect(req.user.id);
    res.json({ overlayPath: overlayPath(key) });
  });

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
    hub.attach(req.sceneRow.user_id, req, res, [["scene", req.sceneRow.scene]]);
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

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
  app.post("/api/images", requireUser, upload.single("image"), (req, res) => {
    const b = req.file?.buffer;
    let ext;
    if (b?.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ext = "png";
    else if (b?.[0] === 255 && b?.[1] === 216 && b?.[2] === 255) ext = "jpg";
    else if (/^GIF8[79]a$/.test(b?.subarray(0, 6).toString())) ext = "gif";
    else if (b?.subarray(0, 4).toString() === "RIFF" && b?.subarray(8, 12).toString() === "WEBP") ext = "webp";
    if (!ext) return res.status(400).json({ error: "PNG / JPEG / GIF / WebP 画像を選択してください" });
    const dir = userImageDir(req.user.id);
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.readdirSync(dir).length >= MAX_IMAGES_PER_USER)
        return res.status(400).json({ error: `画像は${MAX_IMAGES_PER_USER}枚までです` });
      const name = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(dir, name), b);
      res.json({ url: `/uploads/u/${Number(req.user.id)}/${name}` });
    } catch {
      res.status(500).json({ error: "画像を保存できませんでした" });
    }
  });

  app.use(["/api/scene", "/api/images"], (err, req, res, next) => {
    res.status(err.status || (err instanceof multer.MulterError ? 400 : 500)).json({
      error: err.code === "LIMIT_FILE_SIZE" ? "画像は10MB以下にしてください" : "データを処理できませんでした",
    });
  });

  return {
    removeUserImages: (uid) => fs.rmSync(userImageDir(uid), { recursive: true, force: true }),
  };
};
