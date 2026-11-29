// Utilidades de tests de navegador: servidor estático sin dependencias + Playwright si está disponible.
// Si Playwright o Chromium no existen en esta máquina, `launchApp()` devuelve null y los tests se omiten.

import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

export async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE];
  const npx = path.join(homedir(), '.npm', '_npx');
  if (existsSync(npx)) {
    for (const dir of readdirSync(npx)) candidates.push(path.join(npx, dir, 'node_modules', 'playwright', 'index.mjs'));
  }
  for (const candidate of candidates.filter(Boolean)) {
    if (existsSync(candidate)) return import(pathToFileURL(candidate).href);
  }
  try {
    return await import('playwright');
  } catch {
    return null;
  }
}

export function startServer(root = ROOT) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end('no encontrado');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) }));
  });
}

/** Arranca servidor + navegador. Devuelve null si no hay Playwright/Chromium. */
export async function launchApp() {
  const playwright = await loadPlaywright();
  if (!playwright) return null;
  let browser;
  try {
    browser = await playwright.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  } catch (error) {
    if (process.env.DEBUG_BROWSER_TESTS) console.error(error);
    return null;
  }
  const server = await startServer();
  return {
    url: server.url,
    browser,
    /** Contexto limpio (IndexedDB y localStorage propios); el Service Worker va bloqueado salvo `serviceWorkers: 'allow'`. */
    async newPage({ query = '', viewport = { width: 390, height: 800 }, init = null, serviceWorkers = 'block', hasTouch = false, onboarded = true } = {}) {
      const context = await browser.newContext({ viewport, serviceWorkers, hasTouch });
      if (onboarded) await context.addInitScript(() => localStorage.setItem('dashboard.onboarded', '1'));
      if (init) await context.addInitScript(init);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
      await page.goto(`${server.url}${query}`);
      await page.waitForSelector('#tabbar');
      await page.waitForFunction(() => window.__booted === true);
      return { page, context, errors };
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
