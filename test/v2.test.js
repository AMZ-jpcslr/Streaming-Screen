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
  assert.equal(brand.character, "");
  assert.equal(brand.colors.main, "#7B6CF6");
});

test("new user gets a brand and no sample show; shows are private", async () => {
  const a = await login("v2a");
  const b = await login("v2b");
  const st = await a.json("/api/v2/state");
  assert.equal(st.status, 200);
  assert.equal(st.body.shows.length, 0);
  assert.equal(st.body.brand.name, M.defaultBrand().name);
  const id = (await a.json("/api/v2/shows", "POST", { kind: "song" })).body.id;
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
  const brand = M.normalizeBrand({ vtsImage: "/uploads/u/1/abc.png", character: M.SAMPLE_CHARA });
  assert.equal(brand.vtsImage, "/uploads/u/1/abc.png");
  assert.equal(M.normalizeBrand({ vtsImage: "https://evil.example/x.png" }).vtsImage, "");
  const live = M.defaultLive();
  assert.doesNotMatch(R.html(show, brand, live, "main"), /abc\.png|sample-chara/);
  assert.match(R.html(show, brand, live, "main", { preview: true }), /abc\.png/);
  assert.match(R.html(show, brand, live, "wait"), /sample-chara/);
});

test("untouched sample shows from earlier versions are removed on start; edited ones stay", () => {
  const { DatabaseSync } = require("node:sqlite");
  const { openStore } = require("../v2/routes");
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE users (id INTEGER PRIMARY KEY)");
  raw.exec("INSERT INTO users (id) VALUES (1)");
  const store = openStore(raw);
  const sample = M.newShow({ kind: "song", title: "冬のバラード縛り歌枠" });
  const untouched = store.create(1, sample);
  const edited = store.create(1, sample);
  raw.prepare("UPDATE v2_shows SET updated_at = datetime('now', '+1 minute') WHERE id = ?").run(edited.id);
  const used = store.create(1, sample, { ...M.defaultLive(), scene: "main" });
  const mine = store.create(1, M.newShow({ kind: "talk", title: "雑談" }));
  openStore(raw);
  const left = store.shows(1).map((s) => s.id).sort();
  assert.deepEqual(left, [edited.id, used.id, mine.id].sort());
  assert.ok(!left.includes(untouched.id));
});

test("own parts: brand keeps valid ones, scenes place them, OBS gets the real element", () => {
  globalThis.V2Model = M;
  require("../v2/render");
  const R = globalThis.V2Render;
  const brand = M.normalizeBrand({
    parts: [
      { id: "pimg0001", kind: "image", src: "/uploads/u/1/a.png", name: "ロゴ" },
      { id: "pvid0001", kind: "video", src: "/uploads/u/1/b.webm", name: "" },
      { id: "pemb0001", kind: "embed", src: "https://onecomme.example/widget?x=1", name: "コメント" },
      { id: "pbad0001", kind: "embed", src: "javascript:alert(1)" },
      { id: "pbad0002", kind: "image", src: "https://evil.example/x.png" },
    ],
  });
  assert.deepEqual(brand.parts.map((p) => p.id), ["pimg0001", "pvid0001", "pemb0001"]);
  assert.equal(brand.parts[1].name, "動画");
  const show = M.normalizeShow({ scenes: [{ key: "main", extras: [{ id: "pemb0001" }, { id: "pimg0001", layer: "back" }, { id: "pemb0001" }], custom: { x_pemb0001: { x: 10, y: 20, w: 300, h: 400 }, x_nope: { x: 1, y: 1, w: 50, h: 50 } } }] });
  const main = show.scenes.find((s) => s.key === "main");
  assert.equal(main.extras.length, 2);
  assert.ok(!main.custom.x_nope);
  const slots = M.slotsFor(show, main);
  assert.deepEqual(slots.x_pemb0001, { x: 10, y: 20, w: 300, h: 400 });
  const live = M.defaultLive();
  const obs = R.html(show, brand, live, "main");
  assert.match(obs, /<iframe src="https:\/\/onecomme\.example\/widget\?x=1"/);
  assert.match(obs, /\/uploads\/u\/1\/a\.png/);
  assert.ok(obs.indexOf("a.png") < obs.indexOf('data-slot="title"'), "back parts sit behind built-in parts");
  assert.doesNotMatch(R.html(show, brand, live, "main", { preview: true }), /<iframe/);
});

test("uploads accept WebM / MP4 videos for own parts", async () => {
  const a = await login("v2vid");
  const send = async (bytes, name) => {
    const fd = new FormData();
    fd.append("image", new Blob([bytes]), name);
    const r = await a("/api/images", { method: "POST", body: fd });
    return { status: r.status, body: await r.json() };
  };
  const webm = await send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64)]), "a.webm");
  assert.equal(webm.status, 200);
  assert.match(webm.body.url, /\.webm$/);
  const mp4 = await send(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(64)]), "a.mp4");
  assert.match(mp4.body.url, /\.mp4$/);
  assert.equal((await send(Buffer.from("<html>"), "x.html")).status, 400);
});

test("own parts marked いつも置く are placed in every new show and can be pushed to old ones", async () => {
  const a = await login("v2auto");
  const json = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const old = await (await a("/api/v2/shows", json("POST", { kind: "talk" }))).json();
  const brand = {
    ...M.defaultBrand(),
    parts: [
      { id: "pemb0001", kind: "embed", src: "https://example.com/c", name: "わんコメ", auto: { main: { layer: "front", box: { x: 1400, y: 100, w: 480, h: 800 }, asComments: true }, bogus: { layer: "back" } } },
      { id: "pimg0001", kind: "image", src: "/uploads/u/1/a.png", name: "ロゴ" },
    ],
  };
  const saved = (await (await a("/api/v2/brand", json("PUT", brand))).json()).brand;
  assert.deepEqual(Object.keys(saved.parts[0].auto), ["main"], "unknown scene keys are dropped");
  assert.equal(saved.parts[1].auto, undefined);
  const s = await (await a("/api/v2/shows", json("POST", { kind: "song" }))).json();
  const main = (s.show || s).scenes ? (s.show || s).scenes.find((x) => x.key === "main") : null;
  assert.ok(main, "show has a main scene");
  assert.deepEqual(main.extras, [{ id: "pemb0001", layer: "front" }]);
  assert.deepEqual(main.custom.x_pemb0001, { x: 1400, y: 100, w: 480, h: 800 });
  assert.equal(main.parts.comments, false, "the widget replaces the built-in comments");
  const op = (s.show || s).scenes.find((x) => x.key === "op");
  assert.deepEqual(op.extras, []);
  // Old shows: applyAutoParts adds once, and is a no-op the second time.
  const oldShow = old.show || old;
  assert.equal(M.applyAutoParts(oldShow, saved.parts), 1);
  assert.equal(M.applyAutoParts(oldShow, saved.parts), 0);
});

test("backgrounds: templates, own pictures/videos and colours; scene overrides brand", () => {
  const R = require("../v2/render");
  assert.equal(M.normalizeBg({ kind: "tpl", tpl: "nope" }).tpl, "brand");
  assert.deepEqual(M.normalizeBg({ kind: "color", c1: "#112233", c2: "bad", angle: 999 }), { kind: "color", c1: "#112233", angle: 360 });
  assert.equal(M.normalizeBg({ kind: "part", id: "../x" }), null);
  assert.equal(M.normalizeBg("x"), null);
  const brand = M.normalizeBrand({ ...M.defaultBrand(), bg: { kind: "tpl", tpl: "sakura" }, parts: [{ id: "pvid0001", kind: "video", src: "/uploads/u/1/a.webm", name: "動く背景" }] });
  assert.deepEqual(brand.bg, { kind: "tpl", tpl: "sakura" });
  const show = M.newShow({ kind: "talk" });
  const html = (s) => (globalThis.V2Render || R).html(s, brand, M.defaultLive(), "main", {});
  // brand default (light template) -> readable boxes
  assert.match(html(show), /bg-sakura/);
  assert.match(html(show), /v2ov main lightbg/);
  // scene override with own video, darkened
  const main = show.scenes.find((x) => x.key === "main");
  main.bg = M.normalizeBg({ kind: "part", id: "pvid0001", dim: 30 });
  const out = html(M.normalizeShow(show));
  assert.match(out, /<video src="\/uploads\/u\/1\/a\.webm"/);
  assert.match(out, /bgdim" style="opacity:0.3/);
  assert.doesNotMatch(out, /lightbg/);
  // missing part falls back to the brand gradient
  main.bg = { kind: "part", id: "pgone0001", dim: 0 };
  assert.match(html(show), /bg-brand/);
  // colour gradient
  main.bg = M.normalizeBg({ kind: "color", c1: "#000000", c2: "#FF0000", angle: 90 });
  assert.match(html(show), /linear-gradient\(90deg,#000000,#FF0000\)/);
});

test("copying someone else's show fails; broken JSON answers in JSON", async () => {
  const a = await login("v2qa1");
  const b = await login("v2qa2");
  const id = (await a.json("/api/v2/shows", "POST", { kind: "talk" })).body.id;
  assert.equal((await b.json("/api/v2/shows", "POST", { copyFrom: id })).status, 404);
  const r = await b("/api/v2/brand", { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{bad" });
  assert.equal(r.status, 400);
  assert.ok((await r.json()).error);
});

test("iPhone photos (HEIC) are not stored as MP4 video", async () => {
  const a = await login("v2qa3");
  const up = async (bytes) => {
    const fd = new FormData();
    fd.append("image", new Blob([bytes]), "x");
    const r = await a("/api/images", { method: "POST", body: fd });
    return { status: r.status, body: await r.json() };
  };
  const heic = await up(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(12)]));
  assert.equal(heic.status, 400);
  assert.match(heic.body.error, /HEIC/);
  const mp4 = await up(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(12)]));
  assert.equal(mp4.status, 200);
  assert.match(mp4.body.url, /\.mp4$/);
});

test("long titles shrink in the output instead of being cut", () => {
  globalThis.V2Model = M;
  require("../v2/render.js");
  const show = M.normalizeShow({ kind: "talk", title: "あ".repeat(60) });
  const html = globalThis.V2Render.html(show, M.defaultBrand(), M.defaultLive(), "main");
  const fs = Number(/font-size:([\d.]+)px;white-space:nowrap;overflow:hidden"><span/.exec(html)[1]);
  assert.ok(fs < 54 && fs >= 24, `title font ${fs}`);
});

test("new accounts start without the sample 立ち絵; the icon is separate", async () => {
  const a = await login("v2qa4");
  const st = (await a.json("/api/v2/state")).body;
  assert.equal(st.brand.character, "");
  assert.equal(st.brand.avatar, "");
  const b = M.normalizeBrand({ character: M.SAMPLE_CHARA, avatar: "/uploads/u/1/abc-1.png" });
  assert.equal(b.character, M.SAMPLE_CHARA);
  assert.equal(b.avatar, "/uploads/u/1/abc-1.png");
  assert.equal(M.normalizeBrand({ avatar: "https://evil.example/x.png" }).avatar, "");
});

test("the built-in comment box stays out of OBS until there are comments", () => {
  globalThis.V2Model = M;
  require("../v2/render.js");
  const show = M.normalizeShow({ kind: "talk" });
  const R = globalThis.V2Render;
  const out = R.html(show, M.defaultBrand(), M.defaultLive(), "main");
  assert.match(out, /data-slot="comments" [^>]*><\/div>/);
  assert.match(R.html(show, M.defaultBrand(), M.defaultLive(), "main", { preview: true }), /OBSには映りません/);
  assert.match(R.html(show, M.defaultBrand(), M.defaultLive(), "main", { comments: [{ name: "a", text: "こんにちは" }] }), /こんにちは/);
});

test("uploads nobody uses are cleaned up; used and fresh ones stay", async () => {
  const a = await login("v2qa5");
  await a.json("/api/v2/state");
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(16)]);
  const up = async () => {
    const fd = new FormData();
    fd.append("image", new Blob([png]), "x.png");
    return (await (await a("/api/images", { method: "POST", body: fd })).json()).url;
  };
  const used = await up();
  const old = await up();
  const brand = (await a.json("/api/v2/state")).body.brand;
  assert.equal((await a.json("/api/v2/brand", "PUT", { ...brand, character: used })).status, 200);
  // Make both look older than the grace period.
  const file = (u) => path.join(dir, "images", u.split("/")[3], u.split("/")[4]);
  const past = new Date(Date.now() - 3600e3);
  for (const u of [used, old]) fs.utimesSync(file(u), past, past);
  const fresh = await up(); // triggers the clean-up
  assert.ok(fs.existsSync(file(used)));
  assert.ok(!fs.existsSync(file(old)));
  assert.ok(fs.existsSync(file(fresh)));
});
