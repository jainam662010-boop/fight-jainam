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
const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__arenaDebug?.ready && window.__arenaDebug.characters.bothReady, { timeout: 30000 });
  await page.locator('[data-mode="local"]').click();
  await page.locator('[data-lobby="play"]').click();
  await page.waitForFunction(() => window.__arenaDebug.matchResetCount >= 1, { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(2800);
  const pc = await page.evaluate(() => ({ mode: window.__arenaDebug.cameraMode, fov: window.__arenaDebug.camera.fov, aspect: window.__arenaDebug.camera.aspect, bothLoaded: window.__arenaDebug.characters.bothReady }));
  await page.screenshot({ path: path.join(out, 'step2-pc.png') });
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__arenaDebug.cameraMode === 'behind', { timeout: 3000 });
  const alternate = await page.evaluate(() => window.__arenaDebug.cameraMode);
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__arenaDebug.cameraMode === 'side', { timeout: 3000 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(1700);
  const phone = await page.evaluate(() => ({ viewport: window.__arenaDebug.viewport, mode: window.__arenaDebug.cameraMode, fov: window.__arenaDebug.camera.fov, aspect: window.__arenaDebug.camera.aspect, fps: window.__arenaDebug.fps, bothLoaded: window.__arenaDebug.characters.bothReady }));
  await page.screenshot({ path: path.join(out, 'step2-phone.png') });
  console.log(JSON.stringify({ pc, alternate, phone }, null, 2));
} finally { await browser.close(); server.close(); }
