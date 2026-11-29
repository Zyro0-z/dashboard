// Navegador (Chromium): humo de los flujos tocados en la Ronda 1 y simulación de fallos reales con la red interceptada.
// Ningún test debe dejar errores de consola ni excepciones sin capturar.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp } from '../helpers/browser.js';

const app = await launchApp();
after(async () => {
  await app?.close();
});
const skip = () => (app ? false : 'Playwright/Chromium no disponible');

const TOKEN = 'github_pat_PRUEBA_0123456789';
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');
const emptyRemote = () => JSON.stringify({ app: 'dashboard-personal-sync', schemaVersion: 3, subjects: [], blocks: [], activities: [], exceptions: [], events: [], categories: [], gymRoutine: [], gymLog: [], prefs: { gymUrl: { value: '', updatedAt: 0 } } });

/**
 * Intercepta api.github.com. `plan` decide cada petición: { repoPrivate, file: {text,sha}|null, put: fn(n)->{status,body,headers}|null, status, abort }.
 * Devuelve el registro de peticiones.
 */
async function mockGithub(context, plan) {
  const calls = [];
  await context.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = request.url();
    calls.push({ method, url });
    if (plan.abort) return route.abort('internetdisconnected');
    if (plan.status) return route.fulfill({ status: plan.status, headers: plan.statusHeaders ?? {}, json: { message: 'forzado' } });
    if (!url.includes('/contents/')) return route.fulfill({ status: 200, json: { private: plan.repoPrivate ?? true } });
    if (method === 'GET') {
      if (!plan.file) return route.fulfill({ status: 404, json: { message: 'Not Found' } });
      return route.fulfill({ status: 200, headers: { etag: '"e1"' }, json: { type: 'file', encoding: 'base64', sha: plan.file.sha ?? 's1', content: b64(plan.file.text) } });
    }
    const putNumber = calls.filter((c) => c.method === 'PUT').length;
    const custom = plan.put?.(putNumber);
    if (custom) return route.fulfill({ status: custom.status, headers: custom.headers ?? {}, json: custom.body ?? {} });
    plan.file = { text: Buffer.from(JSON.parse(request.postData()).content, 'base64').toString('utf8'), sha: `sha-${putNumber}` };
    return route.fulfill({ status: 200, json: { content: { sha: plan.file.sha } } });
  });
  return calls;
}

const connect = (page) => page.evaluate(async (token) => {
  const { sync } = await import('/js/sync/service.js');
  const result = await sync.connect({ owner: 'usuario', repo: 'dashboard-data', token });
  return { result, state: JSON.parse(JSON.stringify(sync.getState())) };
}, TOKEN);
const syncNow = (page, reason = 'manual') => page.evaluate(async (why) => {
  const { sync } = await import('/js/sync/service.js');
  const result = await sync.syncNow(why);
  return { result, state: JSON.parse(JSON.stringify(sync.getState())) };
}, reason);
const clean = (errors) => errors.filter((e) => !/Failed to load resource|net::ERR/.test(e)); // los fallos de red simulados se registran solos

test('humo: recorrer las vistas con datos de ejemplo, Ajustes → Datos y Próximos no produce errores', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ query: '?now=2026-11-29T10:00' });
  await page.evaluate(async () => {
    const { generateSeed } = await import('/js/seed.js');
    const store = await import('/js/state/store.js');
    const { prefs, ...data } = generateSeed({ date: '2026-11-29', time: '10:00' });
    await store.replaceData(data, prefs);
  });
  for (const tab of ['calendar', 'radar', 'settings', 'today']) {
    await page.click(`#tab-${tab}`);
    await page.waitForSelector(`#panel-${tab}:not([hidden])`);
  }
  await page.click('#tab-settings');
  await page.click('[data-role="row"][data-target="data"]');
  assert.equal(await page.getAttribute('#last-backup', 'data-state'), 'none');
  assert.ok(['persisted', 'best-effort', 'unknown'].includes(await page.getAttribute('#storage-state', 'data-state')));
  await page.click('#tab-radar');
  const rows = await page.locator('#radar-list > li').count();
  assert.ok(rows > 0);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: sin red al conectar → error legible y la app sigue usable', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await mockGithub(context, { abort: true });
  const { result, state } = await connect(page).catch((e) => ({ result: { error: e.message }, state: {} }));
  assert.equal(state.connected ?? false, false);
  assert.ok(result);
  await page.click('#tab-calendar');
  assert.equal(await page.locator('#panel-calendar').isVisible(), true);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: 401 → estado de error de autenticación, sin reintentos automáticos', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const plan = { repoPrivate: true, file: { text: emptyRemote() } };
  const calls = await mockGithub(context, plan);
  assert.equal((await connect(page)).result.ok, true);
  plan.status = 401;
  const { state } = await syncNow(page);
  assert.equal(state.errorCode, 'auth');
  const before = calls.length;
  assert.equal((await syncNow(page, 'auto')).result.skipped, 'fatal');
  assert.equal(calls.length, before);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: 429 con Retry-After → las automáticas esperan y la manual puede reintentar', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const plan = { repoPrivate: true, file: { text: emptyRemote() } };
  const calls = await mockGithub(context, plan);
  await connect(page);
  plan.status = 429;
  plan.statusHeaders = { 'retry-after': '3600' };
  assert.equal((await syncNow(page)).state.errorCode, 'rate-limit');
  const before = calls.length;
  assert.equal((await syncNow(page, 'auto')).result.skipped, 'blocked');
  assert.equal(calls.length, before);
  plan.status = null;
  assert.equal((await syncNow(page)).result.ok, true);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: 409 persistente al subir → conflicto tras 3 intentos y sin pérdida de datos locales', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const plan = { repoPrivate: true, file: { text: emptyRemote() }, put: () => ({ status: 409, body: { message: 'does not match' } }) };
  await mockGithub(context, plan);
  await page.evaluate(async () => (await import('/js/state/store.js')).saveEvent({
    id: 'e1', title: 'Local', categoryId: 'cat-exam', date: '2026-12-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [],
  }));
  const { result } = await connect(page);
  assert.equal(result.error, 'conflict');
  assert.equal(await page.evaluate(async () => (await import('/js/state/store.js')).state.events.length), 1);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: JSON remoto corrupto → invalid-remote, el remoto no se toca y no se reintenta solo', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const plan = { repoPrivate: true, file: { text: '<html>502 Bad Gateway</html>' } };
  const calls = await mockGithub(context, plan);
  const attempt = await page.evaluate(async (token) => {
    const { sync } = await import('/js/sync/service.js');
    try {
      await sync.connect({ owner: 'usuario', repo: 'dashboard-data', token });
      return 'sin-error';
    } catch (error) {
      return error.code;
    }
  }, TOKEN);
  assert.equal(attempt, 'invalid-remote');
  assert.equal(calls.some((c) => c.method === 'PUT'), false);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: un registro inválido en la nube se aparta y el resto se sincroniza («1 registro ignorado»)', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const doc = JSON.parse(emptyRemote());
  const ev = (id, extra = {}) => ({ id, title: id, categoryId: 'cat-exam', date: '2026-12-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt: Date.now(), ...extra });
  doc.events = [ev('malo', { title: 'x'.repeat(500) }), ev('bueno')];
  await mockGithub(context, { repoPrivate: true, file: { text: JSON.stringify(doc) } });
  const { result, state } = await connect(page);
  assert.equal(result.ok, true);
  assert.match(state.message.text, /1 registro ignorado/);
  assert.deepEqual(await page.evaluate(async () => (await import('/js/state/store.js')).state.events.map((e) => e.id)), ['bueno']);
  assert.deepEqual(clean(errors), []);
  await context.close();
});

test('fallo: IndexedDB cerrada por otra versión → aviso fijo «No se puede guardar» con «Recargar», sin excepciones', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('dashboard', 99); // otra pestaña/versión: la conexión de esta página recibe versionchange
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => resolve();
  }));
  await page.evaluate(async () => {
    try {
      await (await import('/js/state/store.js')).saveEvent({
        id: 'zz1', title: 'tras versionchange', categoryId: 'cat-other', date: '2026-12-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [],
      });
    } catch {
      /* el guardado puede fallar: lo que se comprueba es el aviso */
    }
  });
  await page.waitForSelector('#toast[data-state="open"] [data-role="action"]:not([hidden])', { timeout: 10_000 });
  assert.match(await page.locator('#toast [data-role="text"]').textContent(), /No se puede guardar/);
  assert.equal(await page.locator('#toast [data-role="action"]').textContent(), 'Recargar');
  assert.deepEqual(errors.filter((e) => e.startsWith('pageerror')), []);
  await context.close();
});
