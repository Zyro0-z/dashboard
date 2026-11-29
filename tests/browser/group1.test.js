// Navegador (Chromium): fallos silenciosos, deshacer, cierre accidental, foco, arranque fallido y dos pestañas.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp } from '../helpers/browser.js';

const app = await launchApp();
after(async () => {
  await app?.close();
});

const skip = () => (app ? false : 'Playwright/Chromium no disponible');
const EVENT = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2031-05-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});

/** Llama a una acción del store de la página (la CSP prohíbe eval: solo se pasan nombres y datos). */
const act = (page, name, ...args) => page.evaluate(async ([n, a]) => {
  const mod = await import('/js/state/store.js');
  return mod[n](...a);
}, [name, args]);
const read = (page, key) => page.evaluate(async (k) => structuredClone((await import('/js/state/store.js')).state[k]), key);

const goTab = (page, name) => page.click(`#tab-${name}`);
const visible = (page, selector) => page.locator(selector).isVisible();

test('CC-002: un fallo al guardar deja el sheet abierto con el motivo y sin excepciones sueltas', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({
    init: () => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (window.__failPut && this.name === 'events') throw new DOMException('lleno', 'QuotaExceededError');
        return original.apply(this, args);
      };
    },
  });
  await page.evaluate(() => { window.__failPut = true; });
  await page.click('#fab-add');
  await page.fill('#form-quickadd input[name="title"]', 'Entrega');
  await page.click('button[form="form-quickadd"]');
  await page.waitForFunction(() => document.querySelector('#sheet-quickadd [data-role="error"]').textContent !== '');
  assert.equal(await page.locator('#sheet-quickadd [data-role="error"]').textContent(), 'No se pudo guardar.');
  assert.equal(await page.getAttribute('#sheet-quickadd', 'data-state'), 'open');
  assert.equal((await read(page, 'events')).length, 0);
  await page.evaluate(() => { window.__failPut = false; });
  await page.click('button[form="form-quickadd"]');
  await page.waitForFunction(() => document.getElementById('sheet-quickadd').hidden);
  assert.equal((await read(page, 'events')).length, 1);
  assert.deepEqual(errors.filter((e) => e.startsWith('pageerror')), []);
  await context.close();
});

test('CC-002: un rechazo de promesa no capturado llega al registro y avisa con un toast', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  await page.evaluate(() => { Promise.reject(new Error('boom-prueba')); });
  await page.waitForFunction(() => document.getElementById('toast').dataset.state === 'open');
  assert.equal(await page.locator('#toast [data-role="text"]').textContent(), 'Algo ha fallado.');
  const logged = await page.evaluate(async () => (await import('/js/lib/errorlog.js')).getErrors().map((e) => e.message));
  assert.ok(logged.some((m) => m.includes('boom-prueba')));
  await context.close();
});

test('CC-017: tocar fuera con cambios pide confirmación; sin cambios cierra', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  await page.click('#fab-add');
  await page.mouse.click(5, 5); // scrim, sin cambios
  await page.waitForFunction(() => document.getElementById('sheet-quickadd').hidden);

  await page.click('#fab-add');
  await page.fill('#form-quickadd input[name="title"]', 'A medias');
  await page.mouse.click(5, 5);
  await page.waitForSelector('#sheet-confirm[data-state="open"]');
  assert.equal(await page.locator('#sheet-confirm [data-role="title"]').textContent(), 'Descartar cambios');
  await page.click('#sheet-confirm [data-role="cancel"]'); // Seguir editando
  await page.waitForFunction(() => document.getElementById('sheet-confirm').hidden);
  assert.equal(await page.inputValue('#form-quickadd input[name="title"]'), 'A medias');
  assert.equal(await page.getAttribute('#sheet-quickadd', 'data-state'), 'open');

  await page.keyboard.press('Escape'); // Escape también pregunta
  await page.waitForSelector('#sheet-confirm[data-state="open"]');
  await page.click('#sheet-confirm [data-role="confirm"]'); // Descartar
  await page.waitForFunction(() => document.getElementById('sheet-quickadd').hidden);
  await context.close();
});

test('CC-034: dos diálogos de confirmación seguidos resuelven los dos', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  const result = await page.evaluate(async () => {
    const { confirmDialog } = await import('/js/ui/sheets.js');
    const first = confirmDialog({ title: 'Uno', message: 'a' });
    const second = confirmDialog({ title: 'Dos', message: 'b' });
    const firstResult = await first; // resuelta (false) al abrirse la segunda
    document.querySelector('#sheet-confirm [data-role="confirm"]').click();
    return [firstResult, await second, document.querySelector('#sheet-confirm [data-role="title"]').textContent];
  });
  assert.deepEqual(result, [false, true, 'Dos']);
  await context.close();
});

test('CC-018: cambiar el estado desde Próximos ofrece Deshacer y el sello avanza', { skip: skip() }, async () => {
  const { page, context } = await app.newPage({ query: '?now=2031-04-30T10:00' });
  await act(page, 'saveEvent', EVENT('e1'));
  await goTab(page, 'radar');
  const before = (await read(page, 'events'))[0].updatedAt;
  await page.click('#radar-list [data-role="status-btn"]');
  await page.waitForSelector('#toast[data-state="open"] [data-role="action"]:not([hidden])');
  assert.equal((await read(page, 'events'))[0].status, 'progress');
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events[0].status === 'pending');
  assert.ok((await read(page, 'events'))[0].updatedAt > before);
  await context.close();
});

test('CC-018: borrar un evento no pide confirmación y se deshace desde el aviso', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  await act(page, 'saveEvent', EVENT('e1'));
  await page.evaluate(async () => (await import('/js/views/openers.js')).openers.event({ ...(await import('/js/state/store.js')).state.events[0] }, null));
  await page.click('#sheet-event [data-role="delete"]');
  await page.waitForSelector('#toast[data-state="open"] [data-role="action"]:not([hidden])');
  assert.equal(await page.locator('#toast [data-role="text"]').textContent(), 'Evento eliminado.');
  assert.equal((await read(page, 'events')).length, 0);
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.length === 1);
  await context.close();
});

test('CC-009: el repintado periódico no sustituye las filas si nada cambió y conserva el foco si lo hace', { skip: skip() }, async () => {
  const { page, context } = await app.newPage({ query: '?now=2031-04-30T10:00' });
  await act(page, 'saveEvent', EVENT('e1'));
  await goTab(page, 'radar');
  await page.focus('#radar-list [data-role="status-btn"]');
  await page.evaluate(() => { document.querySelector('#radar-list [data-role="status-btn"]').dataset.mark = 'viva'; });
  await page.waitForTimeout(100);
  // Reloj congelado: el tick (cada 30 s) no cambia el minuto ni los datos → no repinta.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await page.evaluate(() => document.activeElement.dataset.mark), 'viva');
  await context.close();
});

test('CC-009: tras repintar por cambio de datos el foco vuelve a la misma posición', { skip: skip() }, async () => {
  const { page, context } = await app.newPage({ query: '?now=2031-04-30T10:00' });
  await act(page, 'saveEvent', EVENT('e1'));
  await act(page, 'saveEvent', EVENT('e2', { date: '2031-05-02' }));
  await goTab(page, 'radar');
  const buttons = page.locator('#radar-list [data-role="status-btn"]');
  await buttons.nth(1).focus();
  await act(page, 'saveEvent', EVENT('e3', { date: '2031-05-03' }));
  await page.waitForFunction(() => document.querySelectorAll('#radar-list [data-role="status-btn"]').length === 3);
  const index = await page.evaluate(() => [...document.querySelectorAll('#radar-list [data-role="status-btn"]')].indexOf(document.activeElement));
  assert.equal(index, 1);
  await context.close();
});

test('CC-008: si un módulo no carga aparece el aviso de arranque con «Recargar»', { skip: skip() }, async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/js/lib/format.js', (route) => route.fulfill({ status: 503, body: 'Sin conexión' }));
  const page = await context.newPage();
  await page.goto(app.url);
  await page.waitForSelector('#boot-error:not([hidden])', { timeout: 4000 });
  assert.equal(await page.locator('#boot-error [data-role="text"]').textContent(), 'No se pudo cargar la app.');
  assert.equal(await page.evaluate(() => window.__booted), false);
  await context.close();
});

test('CC-005: dos pestañas: la otra se refresca y un guardado sobre datos cambiados avisa antes de sobrescribir', { skip: skip() }, async () => {
  const { page: a, context } = await app.newPage({ query: '?now=2031-04-30T10:00' });
  const b = await context.newPage();
  await b.goto(`${app.url}?now=2031-04-30T10:00`);
  await b.waitForFunction(() => window.__booted === true);
  await goTab(b, 'radar');

  await act(a, 'saveEvent', EVENT('e1', { title: 'Parcial 1' }));
  await b.waitForFunction(() => document.querySelectorAll('#radar-list [data-role="open"]').length === 1);

  await b.evaluate(async () => (await import('/js/views/openers.js')).openers.event({ ...(await import('/js/state/store.js')).state.events[0] }, null));
  await act(a, 'saveEvent', { ...(await read(a, 'events'))[0], title: 'Parcial 1 (renombrado)' });
  await b.waitForFunction(async () => (await import('/js/state/store.js')).state.events[0].title.includes('renombrado'));

  await b.evaluate(() => { document.querySelector('#form-event textarea[name="notes"]').value = 'nota nueva'; }); // dentro de «Más» (plegado)
  await b.click('button[form="form-event"]');
  await b.waitForFunction(() => document.querySelector('#sheet-event [data-role="error"]').textContent.includes('cambiado'));
  assert.equal(await b.getAttribute('#sheet-event', 'data-state'), 'open');
  await b.click('button[form="form-event"]'); // segundo intento: sobrescribe a propósito
  await b.waitForFunction(() => document.getElementById('sheet-event').hidden);
  assert.equal((await read(b, 'events'))[0].notes, 'nota nueva');
  await context.close();
});

test('CC-031: una segunda excepción para la misma clase y día abre la existente', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  await act(page, 'saveSubject', { id: 's1', name: 'Física', code: 'FIS', color: 1, teacher: '', notes: '', term: 'Q1' });
  await act(page, 'saveBlock', { id: 'b1', subjectId: 's1', weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
  await act(page, 'saveException', { id: 'x1', date: '2031-05-05', kind: 'cancel', blockId: 'b1', activityId: null, room: '', start: '', end: '', label: '' });
  await page.evaluate(async () => (await import('/js/views/openers.js')).openers.exception(null, null, { date: '2031-05-05', blockId: 'b1', kind: 'cancel' }));
  await page.click('button[form="form-exception"]');
  await page.waitForFunction(() => document.querySelector('#toast [data-role="text"]').textContent.includes('Ya existía'));
  assert.equal((await read(page, 'exceptions')).length, 1);
  assert.equal(await page.locator('#exception-title').textContent(), 'Excepción');
  await context.close();
});
