import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';

const output = path.resolve('.verify');
fs.mkdirSync(output, { recursive: true });
const dist = path.resolve('dist');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const file = path.resolve(dist, decodeURIComponent((req.url || '/').split('?')[0]).slice(1) || 'index.html');
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const executablePath = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(fs.existsSync);
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__arenaDebug?.ready), { timeout: 30000 });
  await page.waitForTimeout(1800);
  await page.locator('[data-lobby="play"]').click();
  await page.waitForTimeout(4500);
  await page.screenshot({ path: path.join(output, `${process.argv[2] || 'capture'}-desktop.png`) });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(600);
  const startFrames = await page.evaluate(() => window.__arenaDebug.framesRendered);
  await page.waitForTimeout(2500);
  const phone = await page.evaluate((start) => ({ viewport: window.__arenaDebug.viewport, fps: Math.round(((window.__arenaDebug.framesRendered - start) / 2.5) * 10) / 10, reportedFps: window.__arenaDebug.fps, frameMs: window.__arenaDebug.frameMs, drawCalls: window.__arenaDebug.drawCalls, triangles: window.__arenaDebug.triangles, quality: window.__arenaDebug.quality }), startFrames);
  await page.screenshot({ path: path.join(output, `${process.argv[2] || 'capture'}-phone.png`) });
  console.log(JSON.stringify({ phone }, null, 2));
} finally { await browser.close(); server.close(); }
