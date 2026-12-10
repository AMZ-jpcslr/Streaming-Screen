const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { validate, create } = require("../studio/schema");
const { createApp } = require("../app");
const { toEvents } = require("../lib/youtube");
const { createSecretBox } = require("../lib/secret-box");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-test-"));
let server, base, svc;
const fakeYoutube = { broadcasts: [], messages: [] };

before(async () => {
  svc = createApp({
    DATA_DIR: dir,
    DEV_LOGIN: "1",
    YOUTUBE_FEATURES: "1",
    YT_POLL_MS: "5000",
    __ytApi: () => ({
      liveBroadcasts: { list: async () => ({ data: { items: fakeYoutube.broadcasts } }) },
      liveChatMessages: { list: async () => ({ data: { items: fakeYoutube.messages.splice(0), nextPageToken: "n", pollingIntervalMillis: 5000 } }) },
    }),
  });
  await new Promise((resolve) => (server = svc.app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  svc.close();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
});

async function login(name) {
  const r = await fetch(`${base}/auth/dev?name=${name}&next=none`, { redirect: "manual" });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const call = (url, opts = {}) => fetch(base + url, { ...opts, headers: { cookie, ...(opts.headers || {}) } });
  call.json = (url, method, body) => call(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return call;
}
const scene = () => ({ version: 1, width: 1920, height: 1080, modules: [create("title"), create("clock"), create("vtuber"), create("chat"), create("alerts")] });

// Read SSE events from a streaming response until predicate matches.
async function sse(url) {
  const ctrl = new AbortController();
  const r = await fetch(base + url, { signal: ctrl.signal });
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let pending = null;
  const events = [];
  return {
    status: r.status,
    async next(pred, ms = 3000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = events.findIndex(pred);
        if (found >= 0) return events.splice(found, 1)[0];
        if (Date.now() > deadline) throw new Error("timeout waiting for SSE event");
        // Keep one pending read so a chunk arriving after the timeout is not lost.
        pending ||= reader.read().then((r) => ((pending = null), r));
        const { value, done } = await Promise.race([pending, new Promise((res) => setTimeout(() => res({ value: null }), 200))]);
        if (done) return null;
        if (value) buf += decoder.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (ev) events.push({ event: ev, data: data ? JSON.parse(data) : null });
        }
      }
    },
    close: () => ctrl.abort(),
  };
}

test("schema accepts new module types and rejects unsafe values", () => {
  assert.doesNotThrow(() => validate(scene()));
  for (const mutate of [
    (s) => (s.width = 0),
    (s) => (s.modules[0].x = Infinity),
    (s) => s.modules.push(s.modules[0]),
    (s) => (s.modules[0].src = "javascript:alert(1)"),
    (s) => (s.modules[0].timezone = "invalid"),
    (s) => (s.modules[0].color = "url(https://example.com)"),
    (s) => (s.modules[3].maxItems = 99),
  ]) {
    const s = scene();
    mutate(s);
    assert.throws(() => validate(s));
  }
});

test("templates produce valid scenes", () => {
  globalThis.SceneSchema = require("../studio/schema");
  require("../studio/templates");
  assert.ok(globalThis.SceneTemplates.length >= 3);
  for (const t of globalThis.SceneTemplates) assert.doesNotThrow(() => validate(t.build()), t.id);
});

test("editor and APIs require login; public pages are open", async () => {
  // /studio forwards to the new studio; the old editor lives at /studio/legacy
  const fwd = await fetch(base + "/studio", { redirect: "manual" });
  assert.equal(fwd.status, 302);
  assert.equal(fwd.headers.get("location"), "/v2");
  assert.equal((await fetch(base + "/studio?youtube=connected", { redirect: "manual" })).headers.get("location"), "/studio/legacy?youtube=connected");
  assert.equal((await fetch(base + "/studio/legacy", { redirect: "manual" })).headers.get("location"), "/?login=required");
  assert.equal((await fetch(base + "/v2", { redirect: "manual" })).headers.get("location"), "/?login=required");
  assert.equal((await fetch(base + "/v2/guest", { redirect: "manual" })).status, 404);
  assert.equal((await fetch(base + "/api/scene")).status, 401);
  assert.equal((await fetch(base + "/api/scene", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(scene()) })).status, 401);
  for (const url of ["/", "/privacy", "/terms", "/studio-assets/render.js", "/health"]) assert.equal((await fetch(base + url)).status, 200, url);
  const privacy = await (await fetch(base + "/privacy")).text();
  assert.match(privacy, /Limited Use|限定的使用/);
  assert.match(privacy, /youtube\.com\/t\/terms/);
});

test("each user has an isolated scene and overlay key", async () => {
  const a = await login("alice");
  const b = await login("bob");
  const sa = scene();
  assert.equal((await a.json("/api/scene", "PUT", sa)).status, 200);
  const ra = await (await a("/api/scene")).json();
  const rb = await (await b("/api/scene")).json();
  assert.deepEqual(ra.scene, sa);
  assert.deepEqual(rb.scene.modules, []);
  assert.equal(rb.isNew, true);
  assert.notEqual(ra.overlayPath, rb.overlayPath);
  const keyA = ra.overlayPath.split("/").pop();
  assert.deepEqual(await (await fetch(`${base}/api/overlay/${keyA}/scene`)).json(), sa);
  assert.equal((await fetch(base + ra.overlayPath)).status, 200);
  assert.equal((await fetch(`${base}/api/overlay/${"x".repeat(32)}/scene`)).status, 404);
  // invalid save keeps previous layout
  assert.equal((await a.json("/api/scene", "PUT", { ...sa, width: -1 })).status, 400);
  assert.deepEqual((await (await a("/api/scene")).json()).scene, sa);
  // cross-site writes are refused
  assert.equal((await a("/api/scene", { method: "PUT", headers: { "Content-Type": "application/json", origin: "https://evil.example" }, body: JSON.stringify(sa) })).status, 403);
});

test("saving pushes the new layout to open overlays; rotating the key revokes them", async () => {
  const a = await login("carol");
  const { overlayPath } = await (await a("/api/scene")).json();
  const key = overlayPath.split("/").pop();
  const stream = await sse(`/api/overlay/${key}/events`);
  assert.equal(stream.status, 200);
  const first = await stream.next((e) => e.event === "scene");
  assert.deepEqual(first.data.modules, []);
  const s = scene();
  const saved = await (await a.json("/api/scene", "PUT", s)).json();
  assert.equal(saved.overlays, 1);
  assert.deepEqual((await stream.next((e) => e.event === "scene")).data, s);
  // test events reach the overlay
  await a.json("/api/test-event", "POST", { kind: "toast" });
  assert.equal((await stream.next((e) => e.event === "yt")).data.kind, "toast");
  const rotated = await (await a("/api/overlay-key/rotate", { method: "POST" })).json();
  assert.notEqual(rotated.overlayPath, overlayPath);
  assert.ok(await stream.next((e) => e.event === "revoked"));
  stream.close();
  assert.equal((await fetch(`${base}/api/overlay/${key}/scene`)).status, 404);
});

test("images are stored per user and validated", async () => {
  const a = await login("dave");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=", "base64");
  const upload = (bytes, call = a) => {
    const f = new FormData();
    f.append("image", new Blob([bytes], { type: "image/png" }), "test.png");
    return call("/api/images", { method: "POST", body: f });
  };
  assert.equal((await upload(png, (u, o) => fetch(base + u, o))).status, 401);
  const x = await (await upload(png)).json();
  const y = await (await upload(png)).json();
  assert.notEqual(x.url, y.url);
  assert.match(x.url, /^\/uploads\/u\/\d+\/[\w-]+\.png$/);
  const r = await fetch(base + x.url);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  const s = scene();
  s.modules.push({ ...create("image"), src: x.url });
  assert.doesNotThrow(() => validate(s));
  assert.equal((await upload(Buffer.from('<svg onload="alert(1)">'))).status, 400);
  assert.equal((await upload(Buffer.alloc(10 * 1024 * 1024 + 1))).status, 400);
});

test("YouTube chat and superchats flow to the overlay only while it is open", async () => {
  const a = await login("erin");
  const me = await (await a("/api/me")).json();
  assert.equal(me.youtube.connected, false);
  assert.equal((await a.json("/api/youtube/enabled", "POST", { enabled: true })).status, 400);
  const user = svc.db.upsertUser({ sub: "dev:erin", email: "erin@localhost", name: "erin" });
  svc.db.saveToken(user.id, "sealed", "Erin Ch");
  assert.equal((await a.json("/api/youtube/enabled", "POST", { enabled: true })).status, 200);
  assert.equal((await (await a("/api/youtube/status")).json()).running, false);

  fakeYoutube.broadcasts = [{ snippet: { liveChatId: "chat1", title: "Live!", actualStartTime: "2026-12-09T00:00:00Z" } }];
  fakeYoutube.messages = [
    { id: "m0", snippet: { displayMessage: "¥100", superChatDetails: { amountDisplayString: "¥100" } }, authorDetails: { displayName: "Old" } },
    { id: "m1", snippet: { displayMessage: "こんばんは" }, authorDetails: { displayName: "Viewer" } },
  ];
  const { overlayPath } = await (await a("/api/scene")).json();
  const stream = await sse(`/api/overlay/${overlayPath.split("/").pop()}/events`);
  await stream.next((e) => e.event === "scene");
  // first page: old superchat shown as chat line, no alert replayed
  const firstChat = await stream.next((e) => e.event === "yt");
  assert.equal(firstChat.data.kind, "chat");
  assert.equal(firstChat.data.text, "こんばんは");
  assert.equal((await (await a("/api/youtube/status")).json()).running, true);
  stream.close();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await (await a("/api/youtube/status")).json()).running, false);
});

test("youtube items map to chat and alert events", () => {
  const evts = toEvents(
    { id: "1", snippet: { displayMessage: "¥500 ありがとう", superChatDetails: { amountDisplayString: "¥500", userComment: "ありがとう" } }, authorDetails: { displayName: "A", isChatSponsor: true } },
    { toasts: true },
  );
  assert.deepEqual(evts.map((e) => e.kind), ["toast", "chat"]);
  assert.equal(evts[0].amount, "¥500");
  const plain = toEvents({ id: "2", snippet: { displayMessage: "hi" }, authorDetails: { displayName: "B", isChatModerator: true } }, { toasts: true });
  assert.deepEqual(plain, [{ kind: "chat", id: "2", name: "B", text: "hi", role: "mod", avatar: "" }]);
});

test("secret box round-trips and detects tampering", () => {
  const box = createSecretBox("k");
  const sealed = box.seal("refresh-token");
  assert.equal(box.open(sealed), "refresh-token");
  assert.notEqual(sealed, box.seal("refresh-token"));
  assert.throws(() => createSecretBox("other").open(sealed));
});

test("account deletion removes data and invalidates the overlay", async () => {
  const a = await login("frank");
  await a.json("/api/scene", "PUT", scene());
  const { overlayPath } = await (await a("/api/scene")).json();
  assert.equal((await a.json("/api/account", "DELETE", { confirm: "nope" })).status, 400);
  assert.equal((await a.json("/api/account", "DELETE", { confirm: "DELETE" })).status, 200);
  assert.equal((await fetch(`${base}/api/overlay/${overlayPath.split("/").pop()}/scene`)).status, 404);
  assert.equal((await a("/api/scene")).status, 401);
});

test("production refuses to start without secrets", () => {
  assert.throws(() => createApp({ NODE_ENV: "production", DATA_DIR: dir }), /SESSION_SECRET/);
});

test("embed modules accept https and localhost widget URLs only", () => {
  const s = scene();
  const embed = { ...create("embed"), src: "https://streamelements.com/overlay/abc" };
  s.modules.push(embed);
  assert.doesNotThrow(() => validate(s));
  for (const src of ["http://localhost:11180/templates/basic/", "http://127.0.0.1:8080/", ""]) {
    embed.src = src;
    assert.doesNotThrow(() => validate(s), src);
  }
  for (const src of ["http://example.com/", "javascript:alert(1)", "data:text/html,x", "https://a b"]) {
    embed.src = src;
    assert.throws(() => validate(s), src);
  }
  embed.src = "";
  embed.embedMode = "popup";
  assert.throws(() => validate(s));
});

test("with YouTube features off, YouTube routes and policy text are hidden", async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-noyt-"));
  const svc2 = createApp({ DATA_DIR: dir2, DEV_LOGIN: "1" });
  const srv = await new Promise((resolve) => {
    const s = svc2.app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const b2 = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await fetch(`${b2}/auth/dev?name=noyt&next=none`, { redirect: "manual" });
    const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const me = await (await fetch(`${b2}/api/me`, { headers: { cookie } })).json();
    assert.equal(me.features.youtube, false);
    assert.equal((await fetch(`${b2}/auth/youtube`, { headers: { cookie }, redirect: "manual" })).status, 404);
    assert.equal((await fetch(`${b2}/api/youtube/status`, { headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${b2}/api/test-event`, { method: "POST", headers: { cookie } })).status, 404);
    for (const page of ["/", "/privacy", "/terms"]) {
      const html = await (await fetch(b2 + page)).text();
      assert.doesNotMatch(html, /youtube\.readonly|YT-->/, page);
    }
    assert.match(await (await fetch(b2 + "/privacy")).text(), /外部ウィジェット/);
  } finally {
    svc2.close();
    srv.closeAllConnections?.();
    await new Promise((resolve) => srv.close(resolve));
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("decoration images accept uploads/https and validate layer and inset", () => {
  const s = scene();
  Object.assign(s.modules[0], { frameSrc: "/uploads/u/1/abc.png", frameLayer: "back", inset: 24 });
  assert.doesNotThrow(() => validate(s));
  s.modules[0].frameSrc = "https://example.com/frame.png";
  assert.doesNotThrow(() => validate(s));
  for (const [k, v] of [["frameSrc", "javascript:alert(1)"], ["frameSrc", "http://example.com/x.png"], ["frameLayer", "middle"], ["inset", -1], ["inset", 5000]]) {
    const t = scene();
    Object.assign(t.modules[0], { frameSrc: "/uploads/u/1/abc.png", [k]: v });
    assert.throws(() => validate(t), `${k}=${v}`);
  }
});

test("an https contact is rendered as an inquiry form link", async () => {
  const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-contact-"));
  const svc3 = createApp({ DATA_DIR: dir3, OPERATOR_CONTACT: "https://forms.gle/abc123", OPERATOR_NAME: "<b>運営</b>" });
  const srv = await new Promise((resolve) => {
    const s = svc3.app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const html = await (await fetch(`http://127.0.0.1:${srv.address().port}/privacy`)).text();
    assert.match(html, /<a href="https:\/\/forms\.gle\/abc123"[^>]*>お問い合わせフォーム<\/a>/);
    assert.match(html, /&lt;b&gt;運営&lt;\/b&gt;/);
  } finally {
    svc3.close();
    await new Promise((resolve) => srv.close(resolve));
    fs.rmSync(dir3, { recursive: true, force: true });
  }
});

test("text decoration and countdown fields are validated", () => {
  const base = () => ({ version: 1, width: 1920, height: 1080, modules: [{ ...create("countdown"), fontFamily: "zenMaru", fontWeight: "bold", align: "center", strokeColor: "#000000", strokeWidth: 4, shadowColor: "#00000099", shadowBlur: 8, shadowX: 2, shadowY: 2 }] });
  assert.doesNotThrow(() => validate(base()));
  for (const mutate of [
    (m) => (m.fontFamily = "Comic Sans; color:red"),
    (m) => (m.strokeWidth = 99),
    (m) => (m.strokeColor = "red"),
    (m) => (m.shadowX = -500),
    (m) => (m.align = "justify"),
    (m) => (m.target = "tomorrow"),
  ]) {
    const s = base();
    mutate(s.modules[0]);
    assert.throws(() => validate(s));
  }
});

test("countdown text formats days, hours and the end message", () => {
  globalThis.SceneSchema = require("../studio/schema");
  require("../studio/render");
  const R = globalThis.SceneRenderer;
  const m = { target: 1_000_000_000, text: "開始！" };
  assert.equal(R.countdown(m, m.target - 65_000), "01:05");
  assert.equal(R.countdown(m, m.target - 3_725_000), "1:02:05");
  assert.equal(R.countdown(m, m.target - 90_061_000), "1日 01:01:01");
  assert.equal(R.countdown(m, m.target), "開始！");
  assert.equal(R.countdown({ target: 0, text: "" }), "--:--");
});

test("users can keep several scenes, each with its own OBS URL", async () => {
  const a = await login("dave");
  const other = await login("erin");
  const list0 = await (await a("/api/scenes")).json();
  assert.equal(list0.scenes.length, 1);
  const main = list0.scenes[0];
  assert.equal(main.name, "メイン");
  // the legacy single-scene API is the first scene
  assert.equal((await (await a("/api/scene")).json()).overlayPath, main.overlayPath);

  const waiting = await (await a.json("/api/scenes", "POST", { name: "待機", scene: scene() })).json();
  assert.ok(waiting.id);
  assert.notEqual(waiting.overlayPath, main.overlayPath);
  assert.equal((await a.json("/api/scenes", "POST", { name: "" })).status, 400);
  assert.equal((await a.json("/api/scenes", "POST", { name: "x", scene: { version: 1 } })).status, 400);

  const keyMain = main.overlayPath.split("/").pop();
  const keyWait = waiting.overlayPath.split("/").pop();
  assert.deepEqual((await (await fetch(`${base}/api/overlay/${keyWait}/scene`)).json()).modules.length, 5);
  assert.deepEqual((await (await fetch(`${base}/api/overlay/${keyMain}/scene`)).json()).modules, []);

  // saving one scene only reaches overlays of that scene
  const mainStream = await sse(`/api/overlay/${keyMain}/events`);
  const waitStream = await sse(`/api/overlay/${keyWait}/events`);
  await mainStream.next((e) => e.event === "scene");
  await waitStream.next((e) => e.event === "scene");
  const next = { ...scene(), width: 1280, height: 720 };
  const saved = await (await a.json(`/api/scenes/${waiting.id}`, "PUT", next)).json();
  assert.equal(saved.overlays, 1);
  assert.equal((await waitStream.next((e) => e.event === "scene")).data.width, 1280);
  await assert.rejects(mainStream.next((e) => e.event === "scene", 600));

  // other users cannot see or change it
  assert.equal((await other(`/api/scenes/${waiting.id}`)).status, 404);
  assert.equal((await other.json(`/api/scenes/${waiting.id}`, "PUT", scene())).status, 404);
  assert.equal((await other(`/api/scenes/${waiting.id}`, { method: "DELETE" })).status, 404);

  // rename, reorder
  assert.equal((await a.json(`/api/scenes/${waiting.id}`, "PATCH", { name: "  オープニング  " })).status, 200);
  assert.equal((await a.json("/api/scenes/order", "PUT", { ids: [waiting.id, main.id] })).status, 200);
  assert.equal((await a.json("/api/scenes/order", "PUT", { ids: [waiting.id] })).status, 400);
  const list1 = (await (await a("/api/scenes")).json()).scenes;
  assert.deepEqual(list1.map((x) => x.name), ["オープニング", "メイン"]);

  // rotating one scene's key revokes only its overlays
  const rotated = await (await a(`/api/scenes/${waiting.id}/rotate`, { method: "POST" })).json();
  assert.ok(await waitStream.next((e) => e.event === "revoked"));
  assert.equal((await fetch(`${base}/api/overlay/${keyWait}/scene`)).status, 404);
  assert.equal((await fetch(`${base}/api/overlay/${rotated.overlayPath.split("/").pop()}/scene`)).status, 200);
  assert.equal((await fetch(`${base}/api/overlay/${keyMain}/scene`)).status, 200);

  // delete; the last scene stays
  assert.equal((await a(`/api/scenes/${waiting.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await a(`/api/scenes/${main.id}`, { method: "DELETE" })).status, 400);
  mainStream.close();
  waitStream.close();
});

test("an existing single-scene database migrates without changing the OBS URL", () => {
  const { DatabaseSync } = require("node:sqlite");
  const { openDb } = require("../lib/db");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ss-migrate-"));
  const old = new DatabaseSync(path.join(d, "streaming-screen.db"));
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', yt_enabled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE scenes (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, overlay_key TEXT NOT NULL UNIQUE, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO users (google_sub, name) VALUES ('g1', 'old user');
  `);
  const data = JSON.stringify(scene());
  old.prepare("INSERT INTO scenes (user_id, data, overlay_key) VALUES (1, ?, ?)").run(data, "k".repeat(32));
  old.close();
  for (let i = 0; i < 2; i++) {
    // opening twice must not duplicate the scene
    const db = openDb(d);
    const list = db.listScenes(1);
    assert.equal(list.length, 1);
    assert.equal(list[0].overlay_key, "k".repeat(32));
    assert.equal(list[0].data, data);
    assert.equal(db.sceneByKey("k".repeat(32)).user_id, 1);
    db.close();
  }
  fs.rmSync(d, { recursive: true, force: true });
});
