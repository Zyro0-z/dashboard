// Migración REAL en Chromium: se arranca la app de la Ronda 1 (tag r1-done, IndexedDB v3), se cargan datos de ejemplo y
// se añaden eventos propios; después se sirve el árbol actual desde el MISMO origen y se comprueba que todo sigue ahí,
// con los campos nuevos en su valor neutro, la copia previa guardada y cero errores de consola.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from '../helpers/browser.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const noErrors = (errors) => assert.deepEqual(errors, []);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function tagExists(tag) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${tag}^{commit}`], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const playwright = tagExists('r1-done') ? await loadPlaywright() : null;
let browser = null;
try {
  browser = playwright ? await playwright.chromium.launch() : null;
} catch {
  browser = null;
}
const oldRoot = browser ? mkdtempSync(path.join(tmpdir(), 'dashboard-r1-')) : null;
if (oldRoot) execFileSync('sh', ['-c', 'git archive r1-done | tar -x -C "$1"', 'sh', oldRoot], { cwd: ROOT });

let root = oldRoot;
const server = browser
  ? http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    try {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(await readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  })
  : null;
if (server) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  if (oldRoot) rmSync(oldRoot, { recursive: true, force: true });
});

test('migración v3 → v4 en un IndexedDB real: no se pierde nada y queda la copia previa', { skip: browser ? false : 'Playwright/Chromium o tag r1-done no disponibles' }, async () => {
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  const boot = async () => {
    await page.goto(origin);
    await page.waitForSelector('#tabbar');
    await page.waitForFunction(() => window.__booted === true);
  };

  // 1) App de la Ronda 1: versión 3 con datos de ejemplo y un evento propio con tarea y nota.
  await boot();
  assert.equal(await page.evaluate(async () => (await import('/js/db/db.js')).DB_VERSION), 3);
  await page.evaluate(async () => {
    const store = await import('/js/state/store.js');
    const { generateSeed } = await import('/js/seed.js');
    const { now } = await import('/js/lib/clock.js');
    const { prefs, ...data } = generateSeed(now());
    await store.replaceData(data, { activeTerm: prefs.activeTerm });
    await store.saveEvent({
      id: 'e-real', title: 'Examen real', categoryId: 'cat-exam', date: '2031-05-01', time: '10:00', endTime: null, place: 'Aula 1', notes: 'importante',
      status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [{ id: 'c1', text: 'Repasar', done: false }],
    });
    await store.saveEvent({ id: 'e-borrado', title: 'Borrado', categoryId: 'cat-exam', date: '2031-06-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [] });
    await store.deleteEvent('e-borrado');
  });
  const before = await page.evaluate(async () => {
    const dump = async (name) => {
      const db = await new Promise((res, rej) => Object.assign(indexedDB.open('dashboard'), { onsuccess: (e) => res(e.target.result), onerror: rej }));
      const out = await new Promise((res) => Object.assign(db.transaction(name).objectStore(name).getAll(), { onsuccess: (e) => res(e.target.result) }));
      db.close();
      return out;
    };
    const names = ['subjects', 'blocks', 'exceptions', 'events', 'categories', 'activities', 'gymLog', 'gymRoutine'];
    return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await dump(n)])));
  });
  assert.ok(before.events.length >= 2 && before.subjects.length > 0 && before.blocks.length > 0, 'hay datos reales que migrar');
  assert.ok(before.events.some((e) => e.id === 'e-borrado' && typeof e.deletedAt === 'number'), 'hay un tombstone');
  noErrors(errors);

  // 2) Mismo origen, árbol actual: sube a la versión 4.
  root = ROOT;
  await boot();
  assert.equal(await page.evaluate(async () => (await import('/js/db/db.js')).DB_VERSION), 4);
  const after_ = await page.evaluate(async () => {
    const dump = async (name) => {
      const db = await new Promise((res, rej) => Object.assign(indexedDB.open('dashboard'), { onsuccess: (e) => res(e.target.result), onerror: rej }));
      const out = await new Promise((res) => Object.assign(db.transaction(name).objectStore(name).getAll(), { onsuccess: (e) => res(e.target.result) }));
      db.close();
      return out;
    };
    const names = ['subjects', 'blocks', 'exceptions', 'events', 'categories', 'activities', 'gymLog', 'gymRoutine'];
    const data = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await dump(n)])));
    const backups = (await dump('meta')).filter((m) => m.key.startsWith('preMigrationBackup'));
    const db = await new Promise((res) => Object.assign(indexedDB.open('dashboard'), { onsuccess: (e) => res(e.target.result) }));
    const stores = [...db.objectStoreNames];
    db.close();
    return { data, backups, stores };
  });

  for (const name of Object.keys(before)) {
    const key = { gymLog: 'date', gymRoutine: 'weekday' }[name] ?? 'id';
    assert.equal(after_.data[name].length, before[name].length, `${name}: mismo número de registros`);
    for (const old of before[name]) {
      const now_ = after_.data[name].find((r) => r[key] === old[key]);
      assert.ok(now_, `${name}: sigue ${old[key]}`);
      for (const [field, value] of Object.entries(old)) assert.deepEqual(now_[field], value, `${name}/${old[key]}.${field} intacto`);
    }
  }
  const real = after_.data.events.find((e) => e.id === 'e-real');
  assert.deepEqual([real.endDate, real.repeat], [null, null], 'campos nuevos en valor neutro');
  assert.equal(real.checklist[0].text, 'Repasar');
  assert.equal(typeof after_.data.events.find((e) => e.id === 'e-borrado').deletedAt, 'number', 'el tombstone sigue siendo tombstone');
  for (const store of ['attendance', 'templates', 'archives', 'archiveBodies', 'examPeriods']) assert.ok(after_.stores.includes(store), `nuevo store ${store}`);
  assert.equal(after_.backups.length, 1, 'copia previa a la migración');
  assert.equal(after_.backups[0].fromVersion, 3);
  assert.equal(JSON.parse(after_.backups[0].json).events.length, before.events.length, 'la copia contiene los eventos de antes');

  // El botón «Copia previa» ofrece esa copia como backup importable (formato 3) con los mismos eventos.
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="data"]');
  await page.waitForFunction(() => !document.getElementById('btn-export-premigration').hidden);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-premigration')]);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(exported.schemaVersion, 3);
  assert.equal(exported.events.length, before.events.filter((e) => typeof e.deletedAt !== 'number').length);
  assert.ok(exported.events.some((e) => e.id === 'e-real'));

  // 3) La app arranca y se usa con normalidad con los datos migrados.
  await page.click('#tab-radar');
  assert.ok((await page.locator('#radar-list > li').count()) > 0);
  noErrors(errors);
  await context.close();
});
