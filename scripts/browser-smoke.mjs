import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';

const distDir = path.resolve('dist');
const outDir = path.resolve('.verify');
const basePath = (process.env.VERIFY_BASE_PATH || '/').replace(/\/?$/, '/');

fs.mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (!reqPath.startsWith(basePath)) {
        res.writeHead(404);
        res.end('Not found (outside basePath)');
        return;
      }
      const rel = reqPath.slice(basePath.length) || 'index.html';
      const target = path.resolve(distDir, rel);
      if (!target.startsWith(distDir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}${basePath}` });
    });
  });
}

async function waitForReady(page) {
  await page.waitForFunction(() => Boolean(window.__arenaDebug && window.__arenaDebug.ready), { timeout: 25000 });
  await page.waitForTimeout(1800);
}

const executablePath = findChrome();
if (!executablePath) {
  console.error('No Chrome/Edge executable found for browser smoke test.');
  process.exit(1);
}

const { server, url } = await startStaticServer();
let browser;

try {
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-gpu-sandbox',
      '--no-sandbox',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedAssets = [];

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) failedAssets.push(`${res.status()} ${res.url()}`);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);

  const report = {};

  for (const level of ['high', 'medium', 'low']) {
    await page.click(`[data-quality="${level}"]`);
    const before = await page.evaluate(() => window.__arenaDebug.framesRendered);
    await page.waitForFunction(
      (prev) => window.__arenaDebug.framesRendered >= prev + 2,
      before,
      { timeout: 30000 },
    );
    const dbg = await page.evaluate(() => window.__arenaDebug);
    report[`desktop_${level}`] = {
      quality: dbg.quality,
      fps: dbg.fps,
      frameMs: dbg.frameMs,
      drawCalls: dbg.drawCalls,
      triangles: dbg.triangles,
      points: dbg.points,
      pixelRatio: dbg.pixelRatio,
      camera: dbg.camera,
      options: dbg.options,
      renderer: dbg.renderer,
      baseUrl: dbg.baseUrl,
      glbLoaded: dbg.glbLoaded,
      glbFailed: dbg.glbFailed,
      glRenderer: dbg.glRenderer,
    };
    await page.screenshot({ path: path.join(outDir, `desktop-${level}.png`) });
  }

  // Capture both maps on desktop Medium
  await page.click('[data-quality="medium"]');
  await page.click('[data-map="frostspire"]');
  const f1 = await page.evaluate(() => window.__arenaDebug.framesRendered);
  await page.waitForFunction((prev) => window.__arenaDebug.framesRendered >= prev + 2, f1, { timeout: 30000 });
  await page.screenshot({ path: path.join(outDir, 'map-frostspire.png') });

  await page.click('[data-map="war-arena"]');
  const f2 = await page.evaluate(() => window.__arenaDebug.framesRendered);
  await page.waitForFunction((prev) => window.__arenaDebug.framesRendered >= prev + 2, f2, { timeout: 30000 });
  await page.screenshot({ path: path.join(outDir, 'map-war-arena.png') });

  // Phone portrait
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-quality="medium"]');
  await page.waitForTimeout(1200);
  report.phone_portrait_medium = await page.evaluate(() => ({
    viewport: window.__arenaDebug.viewport,
    camera: window.__arenaDebug.camera,
    drawCalls: window.__arenaDebug.drawCalls,
    triangles: window.__arenaDebug.triangles,
  }));
  await page.screenshot({ path: path.join(outDir, 'phone-portrait.png') });

  // Phone landscape
  await page.setViewportSize({ width: 844, height: 390 });
  await page.click('[data-quality="low"]');
  await page.waitForTimeout(1200);
  report.phone_landscape_low = await page.evaluate(() => ({
    viewport: window.__arenaDebug.viewport,
    camera: window.__arenaDebug.camera,
    drawCalls: window.__arenaDebug.drawCalls,
    triangles: window.__arenaDebug.triangles,
  }));
  await page.screenshot({ path: path.join(outDir, 'phone-landscape.png') });

  console.log(JSON.stringify({ url, report, consoleErrors, pageErrors, failedAssets }, null, 2));

  if (pageErrors.length > 0) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.close();
}
