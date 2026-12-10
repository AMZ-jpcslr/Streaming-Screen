const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../app");
const M = require("../v2/model");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-v2-"));
let server, base, svc;

before(async () => {
  svc = createApp({ DATA_DIR: dir, DEV_LOGIN: "1", V2_GUEST: "1" });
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
  call.json = async (url, method = "GET", body) => {
    const res = await call(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return call;
}

test("model fills defaults and drops bad values", () => {
  const show = M.normalizeShow({ kind: "song", title: "<b>x</b>", scenes: [{ key: "main", layout: "nope", minutes: -5, custom: { title: { x: 1e9, y: 0, w: 5, h: 5 } } }] });
  assert.equal(show.scenes.length, 5);
  const main = show.scenes.find((s) => s.key === "main");
  assert.equal(main.layout, "right");
  assert.equal(main.minutes, 0);
  assert.deepEqual(main.custom.title, { x: 3840, y: 0, w: 20, h: 20 });
  const brand = M.normalizeBrand({ character: "https://evil.example/x.png", colors: { main: "red" } });
  assert.equal(brand.character, M.SAMPLE_CHARA);
  assert.equal(brand.colors.main, "#7B6CF6");
});

test("new user gets a brand and a sample show; shows are private", async () => {
  const a = await login("v2a");
  const b = await login("v2b");
  const st = await a.json("/api/v2/state");
  assert.equal(st.status, 200);
  assert.equal(st.body.shows.length, 1);
  assert.equal(st.body.shows[0].kind, "song");
  const id = st.body.shows[0].id;
  assert.equal((await b.json(`/api/v2/shows/${id}`, "PUT", {})).status, 404);
  assert.equal((await b.json(`/api/v2/shows/${id}/live`, "POST", { scene: "end" })).status, 404);
});

test("create, edit, go live and read the OBS output", async () => {
  const a = await login("v2c");
  await a.json("/api/v2/state");
  const created = await a.json("/api/v2/shows", "POST", { kind: "game", title: "ゲーム回", scenes: ["wait", "main", "end"] });
  assert.equal(created.status, 200);
  const show = created.body;
  assert.equal(show.scenes.find((s) => s.key === "main").layout, "game");
  assert.equal(show.scenes.find((s) => s.key === "brb").on, false);

  show.setlist = ["A", "B"];
  show.scenes.find((s) => s.key === "main").custom = { title: { x: 10, y: 20, w: 300, h: 80, vertical: true } };
  const saved = await a.json(`/api/v2/shows/${show.id}`, "PUT", show);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.scenes.find((s) => s.key === "main").custom.title, { x: 10, y: 20, w: 300, h: 80, vertical: true });

  const live = await a.json(`/api/v2/shows/${show.id}/live`, "POST", { scene: "main", song: 5, notice: "水分補給中", onAir: true });
  assert.equal(live.body.live.scene, "main");
  assert.equal(live.body.live.song, 1); // clamped to the set list
  assert.ok(live.body.live.startedAt > 0);
  assert.ok(live.body.live.noticeId > 0);

  const key = show.outputPath.split("/").pop();
  const out = await fetch(`${base}/api/v2/output/${key}`).then((r) => r.json());
  assert.equal(out.live.scene, "main");
  assert.equal(out.show.title, "ゲーム回");
  assert.ok(out.brand.colors.main);
  const page = await fetch(base + show.outputPath);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-frame-options"), null); // embeddable in OBS

  const rotated = await a.json(`/api/v2/shows/${show.id}/rotate`, "POST");
  assert.notEqual(rotated.body.outputPath, show.outputPath);
  assert.equal((await fetch(`${base}/api/v2/output/${key}`)).status, 404);

  const copy = await a.json("/api/v2/shows", "POST", { copyFrom: show.id });
  assert.equal(copy.body.title, "ゲーム回（コピー）");
  assert.equal((await a.json(`/api/v2/shows/${show.id}`, "DELETE")).status, 200);
});

test("guest login works only when enabled", async () => {
  const r = await fetch(`${base}/v2`, { redirect: "manual" });
  assert.equal(r.headers.get("location"), "/v2/guest");
  const g = await fetch(`${base}/v2/guest`, { redirect: "manual" });
  assert.equal(g.headers.get("location"), "/v2");
  const cookie = g.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const st = await fetch(`${base}/api/v2/state`, { headers: { cookie } }).then((x) => x.json());
  assert.equal(st.user.guest, true);

  const off = createApp({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-v2off-")) });
  const s2 = await new Promise((resolve) => {
    const s = off.app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  assert.equal((await fetch(`${b2}/v2/guest`, { redirect: "manual" })).status, 404);
  assert.equal((await fetch(`${b2}/v2`, { redirect: "manual" })).headers.get("location"), "/?login=required");
  off.close();
  s2.closeAllConnections?.();
  await new Promise((resolve) => s2.close(resolve));
});

test("v2: VTube Studio scene targets", () => {
  const M = require("../v2/model");
  const show = M.newShow({ kind: "song" });
  const main = show.scenes.find((x) => x.key === "main");
  assert.deepEqual(M.vtsTarget(main), { ...M.VTS_PRESETS.right, size: -30 });
  assert.deepEqual(M.vtsTarget(show.scenes.find((x) => x.key === "brb")), M.VTS_PRESETS.hidden);
  // a recorded position is kept and clamped; "custom" without one falls back
  const n = M.normalizeShow({ ...show, scenes: show.scenes.map((x) => (x.key === "main" ? { ...x, vts: "custom", vtsPos: { x: 0.123456, y: 5000, size: 300, rot: 10 }, vtsHotkey: " 背景_夜 " } : x.key === "op" ? { ...x, vts: "custom" } : x)) });
  const m2 = n.scenes.find((x) => x.key === "main");
  assert.deepEqual(m2.vtsPos, { x: 0.123, y: 1000, size: 100, rot: 10 });
  assert.equal(m2.vtsHotkey, "背景_夜");
  assert.deepEqual(M.vtsTarget(m2), m2.vtsPos);
  assert.equal(n.scenes.find((x) => x.key === "op").vts, "right");
});

test("立ち絵 can be the VTube Studio model: guide in the studio, nothing in OBS", () => {
  globalThis.V2Model = M;
  require("../v2/render");
  const R = globalThis.V2Render;
  const show = M.newShow({ kind: "song" });
  assert.equal(show.scenes.find((s) => s.key === "main").chara, "vts");
  assert.equal(show.scenes.find((s) => s.key === "wait").chara, "image");
  assert.equal(M.normalizeShow({ scenes: [{ key: "main", chara: "nope" }] }).scenes.find((s) => s.key === "main").chara, "vts");
  const brand = M.normalizeBrand({ vtsImage: "/uploads/u/1/abc.png" });
  assert.equal(brand.vtsImage, "/uploads/u/1/abc.png");
  assert.equal(M.normalizeBrand({ vtsImage: "https://evil.example/x.png" }).vtsImage, "");
  const live = M.defaultLive();
  assert.doesNotMatch(R.html(show, brand, live, "main"), /abc\.png|sample-chara/);
  assert.match(R.html(show, brand, live, "main", { preview: true }), /abc\.png/);
  assert.match(R.html(show, brand, live, "wait"), /sample-chara/);
});
