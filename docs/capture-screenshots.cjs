// Optional documentation tool: requires Playwright and Microsoft Edge.
// Uses an ephemeral server and temporary data, never the user's saved layout.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('express');
const { chromium } = require('playwright');
const { create, validate } = require('../studio/schema');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streaming-screen-docs-'));
const outputDir = path.join(__dirname, 'images');
const originalDataDir = process.env.DATA_DIR;
let server, browser;

(async () => {
  process.env.DATA_DIR = dataDir;
  const app = express();
  require('../studio/routes')(app, (_req, _res, next) => next());
  fs.mkdirSync(outputDir, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'logo.jpg'), path.join(dataDir, 'images', 'demo-logo.jpg'));
  const modules = [];
  const add = (type, id, values) => modules.push({ ...create(type), id, ...values });
  add('panel', 'header', { name:'ヘッダー背景', x:0, y:0, width:1920, height:160, background:'#131f35', locked:true });
  add('panel', 'footer', { name:'お知らせ背景', x:0, y:920, width:1920, height:160, background:'#131f35', locked:true });
  add('panel', 'accent', { name:'アクセントライン', x:0, y:156, width:1920, height:10, background:'#a2f4dd', locked:true });
  add('image', 'logo', { name:'チャンネルロゴ', x:30, y:940, width:490, height:120, src:'/uploads/images/demo-logo.jpg' });
  add('text', 'live-label', { name:'配信ラベル', text:'LIVE  /  GAME & TALK', x:46, y:22, width:1000, height:38, fontSize:26, color:'#a2f4dd' });
  add('title', 'stream-title', { name:'配信タイトル', text:'のんびりゲームと、今日のお話。', x:44, y:70, width:1390, height:74, fontSize:54 });
  add('clock', 'clock', { name:'時計 / 日本時間', x:1550, y:70, width:330, height:78, fontSize:58 });
  add('text', 'clock-label', { name:'時計ラベル', text:'TOKYO / JST', x:1550, y:24, width:330, height:38, fontSize:24, color:'#a2f4dd' });
  add('text', 'announcement', { name:'お知らせ', text:'初見さんも、お気軽にコメントどうぞ。', x:580, y:955, width:1270, height:56, fontSize:38 });
  add('text', 'tags', { name:'配信タグ', text:'#ゲーム配信   /   #雑談   /   ご視聴ありがとうございます', x:580, y:1020, width:1270, height:38, fontSize:26, color:'#a2f4dd' });
  add('vtuber', 'vtuber', { name:'VTube Studio 配置枠', x:1400, y:200, width:470, height:680 });
  const scene = validate({ version:1, width:1920, height:1080, modules });
  fs.writeFileSync(path.join(dataDir, 'scene.json'), JSON.stringify(scene));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel:'msedge', headless:true });
  const page = await browser.newPage({ viewport:{ width:1680, height:1120 }, deviceScaleFactor:1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-09-24T09:30:00Z'));
  await page.goto(base + '/studio');
  await page.locator('#layers button').filter({ hasText:'配信タイトル' }).click();
  await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth > 0));
  await page.screenshot({ path:path.join(outputDir, 'studio-editor.png'), fullPage:true });
  await page.locator('#layers button').filter({ hasText:'VTube Studio 配置枠' }).click();
  // No OBS connection is made; this captures the real, disconnected setup panel.
  await page.locator('.properties').screenshot({ path:path.join(outputDir, 'vtube-placement.png') });
  await page.setViewportSize({ width:1920, height:1080 });
  await page.goto(base + '/overlay');
  await page.locator('.title').waitFor();
  await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth > 0));
  assert.equal(await page.locator('.vtuber').count(), 0);
  assert.equal(await page.locator('.resize-handle').count(), 0);
  // Documentation-only checkerboard makes the transparent area legible on GitHub.
  await page.addStyleTag({ content:'body { background: repeating-conic-gradient(#202937 0% 25%, #1a2230 0% 50%) 0 / 40px 40px; }' });
  await page.screenshot({ path:path.join(outputDir, 'overlay-demo.png') });
  assert.deepEqual(errors, []);
  console.log('Captured editor, transparent overlay preview, and VTube Studio setup panel.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(dataDir, { recursive:true, force:true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});
