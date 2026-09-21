const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const { validate, create } = require("../studio/schema");
const mount = require("../studio/routes");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-test-"));
let server, base;
before(async () => {
  process.env.DATA_DIR = dir;
  const app = express();
  mount(app, (req, res, next) =>
    req.get("authorization") === "Bearer test" ? next() : res.sendStatus(401),
  );
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});
const scene = () => ({
  version: 1,
  width: 1920,
  height: 1080,
  modules: [create("title"), create("clock"), create("vtuber")],
});
test("schema rejects invalid dimensions, duplicate IDs, unsafe URLs and timezone", () => {
  assert.doesNotThrow(() => validate(scene()));
  for (const mutate of [
    (s) => (s.width = 0),
    (s) => (s.modules[0].x = Infinity),
    (s) => s.modules.push(s.modules[0]),
    (s) => (s.modules[0].src = "javascript:alert(1)"),
    (s) => (s.modules[0].timezone = "invalid"),
    (s) => (s.modules[0].color = "url(https://example.com)"),
  ]) {
    const s = scene();
    mutate(s);
    assert.throws(() => validate(s));
  }
});
test("protected writes, atomic persistence, invalid save preserves previous layout", async () => {
  const s = scene();
  let r = await fetch(base + "/api/scene", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(s),
  });
  assert.equal(r.status, 401);
  const put = (body) =>
    fetch(base + "/api/scene", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        authorization: "Bearer test",
      },
      body: JSON.stringify(body),
    });
  assert.equal((await put(s)).status, 200);
  assert.deepEqual(await (await fetch(base + "/api/scene")).json(), s);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(dir, "scene.json"))),
    s,
  );
  assert.equal((await put({ ...s, width: -1 })).status, 400);
  assert.deepEqual(await (await fetch(base + "/api/scene")).json(), s);
  assert.equal(
    (
      await fetch(base + "/api/scene", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          authorization: "Bearer test",
        },
        body: "{broken",
      })
    ).status,
    400,
  );
});
test("multiple image uploads are distinct, served, valid in scene; rejects fake images", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = async (bytes, auth = true) => {
    const f = new FormData();
    f.append("image", new Blob([bytes], { type: "image/png" }), "test.png");
    return fetch(base + "/api/images", {
      method: "POST",
      headers: auth ? { authorization: "Bearer test" } : {},
      body: f,
    });
  };
  assert.equal((await upload(png, false)).status, 401);
  const a = await (await upload(png)).json(),
    b = await (await upload(png)).json();
  assert.notEqual(a.url, b.url);
  const r = await fetch(base + a.url);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
  const s = scene();
  s.modules.push({ ...create("image"), src: a.url });
  assert.doesNotThrow(() => validate(s));
  assert.equal(
    (await upload(Buffer.from('<svg onload="alert(1)">'))).status,
    400,
  );
  assert.equal((await upload(Buffer.alloc(10 * 1024 * 1024 + 1))).status, 400);
});
test("editor is protected, overlay and its assets remain public", async () => {
  assert.equal((await fetch(base + "/studio")).status, 401);
  assert.equal(
    (
      await fetch(base + "/studio", {
        headers: { authorization: "Bearer test" },
      })
    ).status,
    200,
  );
  for (const url of [
    "/overlay",
    "/studio-assets/schema.js",
    "/studio-assets/render.js",
  ])
    assert.equal((await fetch(base + url)).status, 200);
});
