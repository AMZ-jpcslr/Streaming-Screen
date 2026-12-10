// Documentation tool: captures README screenshots of the v2 studio.
// Runs an ephemeral server with a throwaway guest account and temporary data.
// Requires Playwright (uses the installed Chromium; set PW_CHANNEL=msedge for Edge).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { createApp } = require("../app");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-docs-"));
const outDir = path.join(__dirname, "images");
let server, svc, browser;

(async () => {
  svc = createApp({ DATA_DIR: dataDir, V2_GUEST: "1", SESSION_SECRET: "docs-only" });
  await new Promise((r) => (server = svc.app.listen(0, "127.0.0.1", r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  fs.mkdirSync(outDir, { recursive: true });
  browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  // Tutorials open on first visit; mark them seen so screens are unobstructed.
  await ctx.addInitScript(() => {
    for (const n of ["home", "new", "studio", "brand", "live"]) localStorage.setItem("ss.tour." + n, "1");
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const settle = async () => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.waitForTimeout(600);
  };
  const shot = async (hash, file) => {
    await page.goto(`${base}/v2${hash}`);
    await page.waitForSelector("#root main", { state: "visible" });
    await settle();
    // The throwaway guest badge is not part of the real (logged-in) screen.
    await page.evaluate(() => document.querySelectorAll(".pill").forEach((el) => el.textContent.includes("ゲスト") && el.remove()));
    await page.screenshot({ path: path.join(outDir, file) });
    console.log("captured", file);
  };

  // Landing / login page first (before the guest session exists).
  await page.goto(base + "/");
  await settle();
  await page.screenshot({ path: path.join(outDir, "v2-login.png") });
  console.log("captured v2-login.png");

  // First login opens the setup.
  await page.evaluate(() => localStorage.removeItem("ss.setup.done"));
  await page.goto(`${base}/v2#/setup`);
  await page.waitForSelector(".setup");
  await page.evaluate(() => V2.setupGo(3));
  await settle();
  await page.screenshot({ path: path.join(outDir, "v2-setup.png") });
  console.log("captured v2-setup.png");
  await page.evaluate(() => V2.setupFinish());

  // New accounts start empty; make the example show used in the screenshots.
  await page.goto(`${base}/v2#/`);
  await page.waitForSelector("#root main", { state: "visible" });
  await page.evaluate(() => {
    const at = new Date(Date.now() + 86400e3);
    at.setHours(21, 0, 0, 0);
    return fetch("/api/v2/shows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "song", title: "冬のバラード縛り歌枠", startAt: at.toISOString(), setlist: ["星降る夜に", "粉雪のメロディ", "ホワイトアウト", "ひだまりの歌", "また明日ね"], next: { when: "12/15 21:00", title: "クリスマス直前 雑談＆歌" } }),
    });
  });
  await page.goto(`${base}/v2?_=1#/`);
  await shot("#/", "v2-home.png");
  const { shows } = await page.evaluate(() => fetch("/api/v2/state").then((r) => r.json()));
  const show = shows[0];
  await shot(`#/studio/${show.id}`, "v2-studio.png");
  await page.click("[data-tour=preview]");
  await page.waitForSelector("#pv .pvlayer");
  await settle();
  await page.screenshot({ path: path.join(outDir, "v2-preview.png") });
  console.log("captured v2-preview.png");
  await page.keyboard.press("Escape");
  await page.evaluate(() => V2.tour());
  for (let i = 0; i < 4; i++) await page.click("#tour .btn.shu");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, "v2-tutorial.png") });
  console.log("captured v2-tutorial.png");
  await page.keyboard.press("Escape");
  await shot("#/brand", "v2-brand.png");
  await shot(`#/live/${show.id}`, "v2-live.png");

  const out = await ctx.newPage();
  await out.setViewportSize({ width: 1920, height: 1080 });
  await out.goto(base + show.outputPath);
  await out.waitForTimeout(1500);
  await out.evaluate(() => document.fonts.ready);
  await out.screenshot({ path: path.join(outDir, "v2-output.jpg"), type: "jpeg", quality: 85 });
  console.log("captured v2-output.jpg");
  if (errors.length) throw new Error("page errors: " + errors.join(" | "));
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) await browser.close();
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    svc?.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
