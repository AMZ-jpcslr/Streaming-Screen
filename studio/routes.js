const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const multer = require("multer");
const { validate } = require("./schema");

module.exports = function mountStudio(app, requireControl) {
  const dataDir = process.env.DATA_DIR || path.join(__dirname, "..", "data");
  const imageDir = path.join(dataDir, "images");
  fs.mkdirSync(imageDir, { recursive: true });
  const scenePath = path.join(dataDir, "scene.json");
  for (const file of [
    "schema.js",
    "render.js",
    "editor.js",
    "obs.js",
    "editor.css",
  ]) {
    app.get(`/studio-assets/${file}`, (_, res) =>
      res.sendFile(path.join(__dirname, file)),
    );
  }
  app.use(
    "/uploads/images",
    express.static(imageDir, {
      immutable: true,
      maxAge: "1y",
      setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
    }),
  );
  app.get("/studio", requireControl, (_, res) =>
    res.sendFile(path.join(__dirname, "editor.html")),
  );
  app.get("/overlay", (_, res) =>
    res.sendFile(path.join(__dirname, "overlay.html")),
  );
  app.get("/api/scene", (_, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(
        fs.existsSync(scenePath)
          ? validate(JSON.parse(fs.readFileSync(scenePath, "utf8")))
          : { version: 1, width: 1920, height: 1080, modules: [] },
      );
    } catch (e) {
      next(e);
    }
  });
  app.put(
    "/api/scene",
    requireControl,
    express.json({ limit: "512kb" }),
    (req, res) => {
      try {
        validate(req.body);
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
      try {
        fs.writeFileSync(scenePath + ".tmp", JSON.stringify(req.body, null, 2));
        fs.renameSync(scenePath + ".tmp", scenePath);
        res.json({ ok: true });
      } catch {
        res
          .status(500)
          .json({
            error:
              "保存できません。データフォルダの書き込み権限を確認してください",
          });
      }
    },
  );
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });
  app.post(
    "/api/images",
    requireControl,
    upload.single("image"),
    (req, res) => {
      const b = req.file?.buffer;
      let ext;
      if (
        b?.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      )
        ext = "png";
      else if (b?.[0] === 255 && b?.[1] === 216 && b?.[2] === 255) ext = "jpg";
      else if (/^GIF8[79]a$/.test(b?.subarray(0, 6).toString())) ext = "gif";
      else if (
        b?.subarray(0, 4).toString() === "RIFF" &&
        b?.subarray(8, 12).toString() === "WEBP"
      )
        ext = "webp";
      if (!ext)
        return res
          .status(400)
          .json({ error: "PNG / JPEG / GIF / WebP 画像を選択してください" });
      const name = `${crypto.randomUUID()}.${ext}`;
      try {
        fs.writeFileSync(path.join(imageDir, name), b);
        res.json({ url: `/uploads/images/${name}` });
      } catch {
        res.status(500).json({ error: "画像を保存できませんでした" });
      }
    },
  );
  app.use(["/api/scene", "/api/images"], (err, req, res, next) => {
    res
      .status(err.status || (err instanceof multer.MulterError ? 400 : 500))
      .json({
        error:
          err.code === "LIMIT_FILE_SIZE"
            ? "画像は10MB以下にしてください"
            : "データを処理できませんでした",
      });
  });
};
