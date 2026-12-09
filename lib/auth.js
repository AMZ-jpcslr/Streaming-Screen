"use strict";
// Google sign-in (openid/email/profile) and a separate, optional YouTube
// connection (youtube.readonly). Keeping them apart means people can build
// layouts without granting YouTube access, and the sensitive scope is only
// requested when a chat/alert module is actually used.
const crypto = require("node:crypto");
const express = require("express");
const { google } = require("googleapis");

const LOGIN_SCOPES = ["openid", "email", "profile"];
const YT_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

function mountAuth(app, { config, db, box, hub, onAccountDeleted, onYoutubeChanged }) {
  const oauthReady = Boolean(config.googleClientId && config.googleClientSecret && config.publicUrl);
  const redirectUri = `${config.publicUrl}/auth/callback`;
  const client = () =>
    new google.auth.OAuth2(config.googleClientId, config.googleClientSecret, redirectUri);
  const allowed = (email) =>
    !config.allowedEmails.length || config.allowedEmails.includes(String(email).toLowerCase());

  function currentUser(req) {
    const id = req.session?.uid;
    return id ? db.userById(id) || null : null;
  }
  function requireUser(req, res, next) {
    const user = currentUser(req);
    if (!user) {
      if (req.method === "GET" && !req.originalUrl.startsWith("/api/"))
        return res.redirect("/?login=required");
      return res.status(401).json({ error: "ログインしてください" });
    }
    req.user = user;
    next();
  }
  function startFlow(req, res, mode, opts) {
    if (!oauthReady) return res.status(503).send("Googleログインが設定されていません（GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / PUBLIC_URL）");
    const state = crypto.randomBytes(16).toString("base64url");
    req.session.oauth = { state, mode };
    res.redirect(client().generateAuthUrl({ state, ...opts }));
  }

  app.get("/auth/google", (req, res) =>
    startFlow(req, res, "login", { scope: LOGIN_SCOPES, prompt: "select_account" }),
  );
  if (config.youtubeFeatures) app.get("/auth/youtube", requireUser, (req, res) =>
    startFlow(req, res, "youtube", {
      scope: [YT_SCOPE],
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: true,
      login_hint: req.user.email || undefined,
    }),
  );

  app.get("/auth/callback", async (req, res) => {
    const pending = req.session?.oauth;
    req.session.oauth = null;
    if (req.query.error) return res.redirect(pending?.mode === "youtube" ? "/studio?youtube=cancelled" : "/?login=cancelled");
    if (!pending || !req.query.state || req.query.state !== pending.state || !req.query.code)
      return res.status(400).send("ログイン情報が一致しません。もう一度お試しください。");
    try {
      const c = client();
      const { tokens } = await c.getToken(String(req.query.code));
      if (pending.mode === "login") {
        const ticket = await c.verifyIdToken({ idToken: tokens.id_token, audience: config.googleClientId });
        const p = ticket.getPayload();
        if (!p?.sub || !p.email_verified) throw new Error("unverified account");
        if (!allowed(p.email)) return res.redirect("/?login=invite-only");
        const user = db.upsertUser({ sub: p.sub, email: p.email, name: p.name || p.email });
        req.session.uid = user.id;
        return res.redirect("/studio");
      }
      const user = currentUser(req);
      if (!user) return res.redirect("/?login=required");
      if (!tokens.refresh_token || !String(tokens.scope || "").includes(YT_SCOPE))
        return res.redirect("/studio?youtube=missing-permission");
      c.setCredentials(tokens);
      let channelTitle = "";
      try {
        const r = await google.youtube({ version: "v3", auth: c }).channels.list({ part: ["snippet"], mine: true });
        channelTitle = r.data.items?.[0]?.snippet?.title || "";
      } catch {
        /* the token still works for chat; the title is only cosmetic */
      }
      db.saveToken(user.id, box.seal(tokens.refresh_token), channelTitle);
      onYoutubeChanged?.(user.id);
      res.redirect("/studio?youtube=connected");
    } catch (e) {
      console.error("[auth] callback failed", e.message);
      res.status(500).send("ログインに失敗しました。時間をおいて再度お試しください。");
    }
  });

  // Local development and automated tests only.
  if (config.devLogin) {
    app.get("/auth/dev", (req, res) => {
      const name = String(req.query.name || "dev").replace(/[^\w-]/g, "").slice(0, 32) || "dev";
      const user = db.upsertUser({ sub: `dev:${name}`, email: `${name}@localhost`, name });
      req.session.uid = user.id;
      res.redirect(req.query.next === "none" ? "/api/me" : "/studio");
    });
  }

  app.post("/auth/logout", (req, res) => {
    req.session = null;
    res.json({ ok: true });
  });

  app.get("/api/me", requireUser, (req, res) => {
    const token = db.tokenFor(req.user.id);
    res.set("Cache-Control", "no-store").json({
      name: req.user.name,
      email: req.user.email,
      youtube: { connected: Boolean(token), channelTitle: token?.channel_title || "", enabled: Boolean(req.user.yt_enabled) },
      oauthReady,
      features: { youtube: config.youtubeFeatures },
    });
  });

  async function revoke(userId) {
    const token = db.tokenFor(userId);
    if (!token) return;
    db.deleteToken(userId);
    try {
      await client().revokeToken(box.open(token.refresh_enc));
    } catch {
      /* already revoked on Google's side */
    }
  }

  // Kept even with YouTube features off so earlier connections can be removed.
  app.post("/api/youtube/disconnect", requireUser, async (req, res) => {
    await revoke(req.user.id);
    db.setYtEnabled(req.user.id, false);
    onYoutubeChanged?.(req.user.id);
    res.json({ ok: true });
  });

  app.delete("/api/account", requireUser, express.json(), async (req, res) => {
    if (req.body?.confirm !== "DELETE") return res.status(400).json({ error: "確認文字列が違います" });
    const id = req.user.id;
    await revoke(id);
    hub.disconnect(id);
    db.deleteUser(id);
    onAccountDeleted?.(id);
    req.session = null;
    res.json({ ok: true });
  });

  return { requireUser, currentUser, oauthReady, YT_SCOPE, client };
}

module.exports = { mountAuth };
