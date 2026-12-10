"use strict";
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cookieSession = require("cookie-session");
const { openDb } = require("./lib/db");
const { createHub } = require("./lib/hub");
const { createSecretBox } = require("./lib/secret-box");
const { mountAuth } = require("./lib/auth");
const { createYoutubePoller } = require("./lib/youtube");
const mountStudio = require("./studio/routes");
const mountV2 = require("./v2/routes");

function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const config = {
    production,
    dataDir: env.DATA_DIR || path.join(__dirname, "data"),
    publicUrl: String(env.PUBLIC_URL || "").replace(/\/$/, ""),
    googleClientId: env.GOOGLE_CLIENT_ID || env.YT_CLIENT_ID || "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || env.YT_CLIENT_SECRET || "",
    sessionSecret: env.SESSION_SECRET || "",
    tokenKey: env.TOKEN_ENC_KEY || "",
    allowedEmails: String(env.ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    devLogin: !production && env.DEV_LOGIN === "1",
    // YouTube chat / Super Chat features need Google's sensitive-scope review,
    // so they stay off until YOUTUBE_FEATURES=1.
    youtubeFeatures: env.YOUTUBE_FEATURES === "1",
    ytPollMs: Number(env.YT_POLL_MS || 10000),
    ytDailyBudget: Number(env.YT_DAILY_UNIT_BUDGET || 9000),
    // Lets visitors try the v2 studio with a throwaway account (preview deployments only).
    v2Guest: env.V2_GUEST === "1",
    contact: env.OPERATOR_CONTACT || "",
    operator: env.OPERATOR_NAME || "",
  };
  if (production) {
    const missing = ["SESSION_SECRET", "TOKEN_ENC_KEY", "PUBLIC_URL"].filter((k) => !env[k]);
    if (missing.length) throw new Error(`本番環境では ${missing.join(", ")} を設定してください`);
  }
  config.sessionSecret ||= "dev_only_session_secret";
  config.tokenKey ||= "dev_only_token_key";
  return config;
}

function createApp(env = process.env) {
  const config = loadConfig(env);
  const db = openDb(config.dataDir);
  const hub = createHub();
  const box = createSecretBox(config.tokenKey);
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" });
    // OBS overlays must be embeddable as a browser source; everything else is not framable.
    if (!req.path.startsWith("/overlay/")) res.set("X-Frame-Options", "DENY");
    next();
  });
  app.use(
    cookieSession({
      name: "ss_session",
      secret: config.sessionSecret,
      httpOnly: true,
      sameSite: "lax",
      secure: config.production,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    }),
  );
  // Reject cross-site state changes even if a browser ignores SameSite.
  app.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin && origin !== `${req.protocol}://${req.get("host")}` && origin !== config.publicUrl)
      return res.status(403).json({ error: "不正なリクエストです" });
    next();
  });

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/assets", express.static(path.join(__dirname, "assets"), { maxAge: "1h" }));

  let poller;
  let studio;
  const auth = mountAuth(app, {
    config,
    db,
    box,
    hub,
    onYoutubeChanged: (id) => poller?.reconcile(id),
    onAccountDeleted: (id) => {
      poller?.reconcile(id);
      studio?.removeUserImages(id);
    },
  });
  if (config.youtubeFeatures) mountYoutube();
  function mountYoutube() {
  poller = createYoutubePoller({ db, box, hub, oauthClient: auth.client, config, api: env.__ytApi || null });

  app.get("/api/youtube/status", auth.requireUser, (req, res) => {
    res.set("Cache-Control", "no-store").json({ ...poller.status(req.user.id), overlays: hub.count(req.user.id) });
  });
  app.post("/api/youtube/enabled", auth.requireUser, express.json(), (req, res) => {
    const on = Boolean(req.body?.enabled);
    if (on && !db.tokenFor(req.user.id)) return res.status(400).json({ error: "先にYouTubeを連携してください" });
    db.setYtEnabled(req.user.id, on);
    poller.reconcile(req.user.id);
    res.json({ enabled: on });
  });
  }

  studio = mountStudio(app, { db, hub, requireUser: auth.requireUser, dataDir: config.dataDir, features: { youtube: config.youtubeFeatures } });

  mountV2(app, { db, hub, requireUser: auth.requireUser, currentUser: auth.currentUser, guest: config.v2Guest });

  // Public pages (landing, privacy policy, terms). Operator details come from env.
  const pagesDir = path.join(__dirname, "pages");
  const fill = (html) =>
    html
      .replaceAll("{{CONTACT}}", contactHtml(config.contact))
      .replaceAll("{{OPERATOR}}", escapeHtml(config.operator || "Streaming Screen 運営者"))
      .replaceAll("{{INVITE_ONLY}}", config.allowedEmails.length ? "" : "hidden")
      // <!--YT-->…<!--/YT--> blocks only appear when YouTube features are on.
      .replace(/<!--YT-->([\s\S]*?)<!--\/YT-->/g, (_, inner) => (config.youtubeFeatures ? inner : ""))
      .replace(/<!--NOYT-->([\s\S]*?)<!--\/NOYT-->/g, (_, inner) => (config.youtubeFeatures ? "" : inner));
  for (const [route, file] of [["/", "index.html"], ["/privacy", "privacy.html"], ["/terms", "terms.html"]]) {
    app.get(route, (_req, res) => res.type("html").send(fill(fs.readFileSync(path.join(pagesDir, file), "utf8"))));
  }
  app.use("/pages-assets", express.static(path.join(pagesDir, "assets"), { maxAge: "1h" }));

  app.use((_req, res) => res.status(404).type("text").send("Not found"));

  return {
    app,
    config,
    db,
    hub,
    close() {
      poller?.stopAll();
      hub.close();
      db.close();
    },
  };
}

// A https URL (e.g. an inquiry form) becomes a link; anything else is shown as text.
function contactHtml(contact) {
  if (!contact) return "（運営者の連絡先を設定してください）";
  if (/^https:\/\/[^\s"'<>]+$/.test(contact))
    return `<a href="${escapeHtml(contact)}" target="_blank" rel="noopener">お問い合わせフォーム</a>`;
  return escapeHtml(contact);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

module.exports = { createApp, loadConfig };
