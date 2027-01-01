import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';

const dist = path.resolve('dist');
const out = path.resolve('.verify');
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const file = path.resolve(dist, decodeURIComponent((req.url || '/').split('?')[0]).slice(1) || 'index.html');
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const executablePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let browser;
browser = await chromium.launch({ headless: true, executablePath, args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--no-sandbox'] });
let releaseModels;
let delayedRequests = 0;
let releaseGate = new Promise((resolve) => { releaseModels = resolve; });
const consoleErrors = [];
const pageErrors = [];
const modelResponses = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.route(/\/assets\/models\/characters\/.*\.glb(?:\?.*)?$/, async (route) => {
    delayedRequests += 1;
    await releaseGate;
    await route.continue();
  });
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => { if (res.url().includes('/assets/models/characters/')) modelResponses.push({ status: res.status(), url: res.url() }); });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__arenaDebug?.ready), { timeout: 30000 });
  await page.evaluate(() => {
    window.__webglContextLosses = 0;
    document.querySelector('canvas')?.addEventListener('webglcontextlost', () => { window.__webglContextLosses += 1; });
  });
  await page.waitForFunction(() => window.__arenaDebug.framesRendered > 3 && window.__arenaDebug.characters.p1Loaded === false, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-lobby="play"]').length > 0, { timeout: 10000 });
  await page.locator('[data-lobby="play"]').click();
  await page.waitForTimeout(350);
  const blockedStart = await page.evaluate(() => ({ characters: window.__arenaDebug.characters, matchResetCount: window.__arenaDebug.matchResetCount, countdownVisible: Boolean(document.querySelector('.countdown-pop')) }));
  releaseModels();
  await page.waitForFunction(() => window.__arenaDebug.characters.bothReady && window.__arenaDebug.matchResetCount >= 1, { timeout: 30000 });
  let rematches = 0;
  for (let i = 0; i < 20; i += 1) {
    const before = await page.evaluate(() => window.__arenaDebug.matchResetCount);
    await page.locator('[data-pause-btn]').click();
    await page.locator('[data-p="rematch"]').click();
    await page.waitForFunction((prev) => window.__arenaDebug.matchResetCount > prev && window.__arenaDebug.characters.bothReady, before, { timeout: 10000 });
    rematches += 1;
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: path.join(out, 'step1-pc.png') });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(1500);
  const start = await page.evaluate(() => window.__arenaDebug.framesRendered);
  await page.waitForTimeout(2000);
  const phone = await page.evaluate((initial) => ({ viewport: window.__arenaDebug.viewport, fps: Math.round(((window.__arenaDebug.framesRendered - initial) / 2) * 10) / 10, reportedFps: window.__arenaDebug.fps, drawCalls: window.__arenaDebug.drawCalls, triangles: window.__arenaDebug.triangles }), start);
  await page.screenshot({ path: path.join(out, 'step1-phone.png') });
  const contextLosses = await page.evaluate(() => window.__webglContextLosses);
  console.log(JSON.stringify({ blockedStart, delayedCharacterRequests: delayedRequests, successfulCharacterResponses: modelResponses.filter((r) => r.status === 200).length, failedCharacterResponses: modelResponses.filter((r) => r.status >= 400), rematches, phone, contextLosses, consoleErrors, pageErrors }, null, 2));
} finally {
  releaseModels?.();
  await browser.close();
  server.close();
}
