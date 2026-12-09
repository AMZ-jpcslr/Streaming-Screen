"use strict";
// AES-256-GCM for YouTube refresh tokens at rest. The key comes from
// TOKEN_ENC_KEY (any long random string); it never touches the database.
const crypto = require("node:crypto");

function createSecretBox(secret) {
  const key = crypto.createHash("sha256").update(String(secret)).digest();
  return {
    seal(plain) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
      return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
    },
    open(sealed) {
      const [iv, tag, body] = String(sealed)
        .split(".")
        .map((s) => Buffer.from(s, "base64url"));
      const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(body), d.final()]).toString("utf8");
    },
  };
}

module.exports = { createSecretBox };
