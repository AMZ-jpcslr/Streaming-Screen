// Optional real-browser smoke test. Requires Playwright (set BROWSER_CHANNEL=msedge to use Edge).
// Runs its own server and uses an isolated temporary data directory.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "streaming-screen-browser-"));
const port = Number(process.env.TEST_PORT || 3197);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["server.js"], {
  cwd: path.join(__dirname, ".."),
  env: {
    ...process.env,
    PORT: String(port),
    HOST: "127.0.0.1",
    DATA_DIR: dir,
    DEV_LOGIN: "1",
    NODE_ENV: "development",
  },
  stdio: "pipe",
});
let browser, page;
(async () => {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Server startup timeout")),
      15000,
    );
    server.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("listening")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on("error", reject);
    server.on("exit", (code) => {
      if (code) reject(new Error(`Server exit ${code}`));
    });
  });
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}) });
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Mock OBS at the transport boundary: verify authenticated v5 exchange and placement.
  const requests = [];
  await page.routeWebSocket("**", (ws) => {
    ws.onMessage((raw) => {
      const message = JSON.parse(raw);
      if (message.op === 1) {
        assert.ok(message.d.authentication);
        ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
      } else if (message.op === 6) {
        const { requestType, requestId, requestData } = message.d;
        requests.push({ requestType, requestData });
        const responseData =
          {
            GetCurrentProgramScene: { currentProgramSceneName: "配信" },
            GetSceneItemList: {
              sceneItems: [
                { sceneItemId: 7, sourceName: "VTube Studio Capture" },
              ],
            },
            GetVideoSettings: { baseWidth: 1920, baseHeight: 1080 },
          }[requestType] || {};
        ws.send(
          JSON.stringify({
            op: 7,
            d: {
              requestId,
              requestStatus: { result: true, code: 100 },
              responseData,
            },
          }),
        );
      }
    });
    ws.send(
      JSON.stringify({
        op: 0,
        d: {
          rpcVersion: 1,
          authentication: { salt: "test-salt", challenge: "test-challenge" },
        },
      }),
    );
  });
  await page.goto(base + "/auth/dev?name=smoke");
  await page.locator("#templates[open]").waitFor();
  await page.locator("#templates form button").click();
  await page.locator("#add button:not([disabled])").first().waitFor();
  await page.getByRole("button", { name: "T 表題", exact: true }).click();
  await page.locator("#prop-text").fill("配信テスト <script>alert(1)</script>");
  await page.locator("#prop-text").press("Tab");
  // Paint-style colour picker: pick from the square, lower opacity, commit as one undo step.
  await page.locator("#prop-color").click();
  const sq = await page.locator(".cp-square").boundingBox();
  await page.mouse.click(sq.x + sq.width - 2, sq.y + 2);
  await page.locator(".cp-hex").fill("#ff0000");
  await page.locator(".cp-alpha-num").fill("50");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole("button", { name: "決定" }).click();
  assert.equal(await page.locator(".cp-pop").count(), 0);
  assert.match(await page.locator("#prop-color").innerText(), /#ff000080/);
  assert.equal(await page.locator("#stage .title").evaluate((e) => getComputedStyle(e).color), "rgba(255, 0, 0, 0.5)");
  await page.locator("#prop-background").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".cp-pop").count(), 0);
  const title = page.locator("#stage .title");
  const box = await title.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 60, { steps: 5 });
  await page.mouse.up();
  if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });
  assert.ok(Number(await page.locator("#prop-x").inputValue()) > 80);
  await page.locator("#prop-width").fill("800");
  await page.locator("#prop-width").press("Tab");
  await page.locator("#duplicate").click();
  assert.equal(await page.locator("#stage .title").count(), 2);
  await page.locator("#undo").click();
  assert.equal(await page.locator("#stage .title").count(), 1);
  await page.locator("#redo").click();
  assert.equal(await page.locator("#stage .title").count(), 2);
  await page.locator("#remove").click();
  await page.getByRole("button", { name: "◷ 時計", exact: true }).click();
  await page.locator("#prop-y").fill("250");
  await page.locator("#prop-y").press("Tab");
  await page.getByRole("button", { name: "▧ 画像", exact: true }).click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=",
    "base64",
  );
  await page
    .locator("#properties input[type=file]").first()
    .setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: png });
  await page.waitForFunction(() =>
    document.querySelector("#prop-src")?.value.includes("/uploads/u/"),
  );
  await page
    .getByRole("button", { name: "◇ VTube Studio", exact: true })
    .click();
  await page.locator("#prop-x").fill("1350");
  await page.locator("#prop-x").press("Tab");
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.startsWith("保存しました"),
  );
  const overlay = await browser.newPage();
  await overlay.goto(await page.locator("#overlay-url").inputValue());
  await overlay.locator(".title").waitFor();
  assert.equal(await overlay.locator(".vtuber").count(), 0);
  assert.equal(await overlay.locator(".clock").count(), 1);
  assert.match(await overlay.locator(".title").textContent(), /<script>/);
  assert.equal(await overlay.locator("#stage script").count(), 0);
  await page.reload();
  await page.locator("#stage .title").waitFor();
  assert.equal(await page.locator("#layers button").count(), 4);
  await page.locator("#layers button").filter({ hasText: "表題" }).click();
  await page.locator("#prop-visible").uncheck();
  await page.locator("#save").click();
  await overlay.waitForFunction(
    () => document.querySelectorAll(".title").length === 0,
  );
  await page.locator("#prop-visible").check();
  await page.locator("#save").click();
  await overlay.locator(".title").waitFor();
  await page
    .locator("#layers button")
    .filter({ hasText: "VTube Studio" })
    .click();
  await page.locator("#obs-password").fill("test-password");
  await page.locator("#obs-connect").click();
  await page.waitForFunction(
    () => document.querySelector("#obs-source").options.length === 1,
  );
  await page.locator("#obs-apply").click();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.startsWith("OBSソースの位置"),
  );
  const transform = requests.find(
    (x) => x.requestType === "SetSceneItemTransform",
  );
  assert.equal(transform.requestData.sceneItemTransform.positionX, 1350);
  assert.equal(transform.requestData.sceneItemId, 7);
  fs.mkdirSync(path.join(__dirname, "..", "test-results"), { recursive: true });
  await page.screenshot({
    path: path.join(__dirname, "..", "test-results", "studio-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 600, height: 900 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.screenshot({
    path: path.join(__dirname, "..", "test-results", "studio-mobile.png"),
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: login, edit, drag, undo/redo, upload, save/reload, overlay sync (SSE), safe text, OBS v5 placement, responsive layout",
  );
})()
  .catch(async (e) => {
    console.error(e);
    if (page)
      console.error("UI status:", await page.locator("#status").textContent());
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) await browser.close();
    server.kill();
    await new Promise((r) =>
      server.exitCode !== null ? r() : server.once("exit", r),
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
