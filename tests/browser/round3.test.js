// Navegador (Chromium): humo de las funciones de la Ronda 3. Cada prueba exige cero errores de consola.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp } from '../helpers/browser.js';

const app = await launchApp();
after(async () => {
  await app?.close();
});
const skip = () => (app ? false : 'Playwright/Chromium no disponible');

const EVENT = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2031-05-01', time: null, endTime: null, endDate: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const act = (page, name, ...args) => page.evaluate(async ([n, a]) => (await import('/js/state/store.js'))[n](...a), [name, args]);
const read = (page, key) => page.evaluate(async (k) => structuredClone((await import('/js/state/store.js')).state[k]), key);
const today = (page) => page.evaluate(async () => (await import('/js/lib/clock.js')).now().date);
const plus = (page, date, n) => page.evaluate(async ([d, k]) => (await import('/js/lib/dates.js')).addDays(d, k), [date, n]);
const noErrors = (errors) => assert.deepEqual(errors, []);
const seed = (page) =>
  page.evaluate(async () => {
    const { generateSeed } = await import('/js/seed.js');
    const { now } = await import('/js/lib/clock.js');
    const store = await import('/js/state/store.js');
    const { prefs, ...data } = generateSeed(now());
    await store.replaceData(data, { activeTerm: prefs.activeTerm });
  });

test('bloque 1: escritorio (≥960 px): layout regular, puntero fino, panel de detalle y navegación lateral', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 1280, height: 800 } });
  assert.equal(await page.getAttribute('#shell', 'data-layout'), 'regular');
  assert.equal(await page.getAttribute('#tabbar', 'aria-orientation'), 'vertical');
  assert.equal(await page.locator('#detail-pane').isVisible(), true);
  const d = await today(page);
  await act(page, 'saveEvent', EVENT('a', { title: 'Parcial', date: await plus(page, d, 2), time: '10:00', place: 'Aula 3', notes: 'Temas 1-4' }));
  await page.click('#tab-radar');
  await page.locator('#radar-list > li [data-role="open"]').first().click();
  await page.waitForSelector('#detail-pane[data-kind="event"]');
  assert.equal(await page.locator('#sheet-event').isHidden(), true, 'en escritorio no se abre el editor al elegir');
  assert.match(await page.locator('#detail-pane [data-role="event-title"]').innerText(), /Parcial/);
  assert.match(await page.locator('#detail-pane [data-role="event-place"]').innerText(), /Aula 3/);
  await page.click('#detail-pane [data-role="event-edit"]');
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#sheet-event [data-role="close"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').hidden);
  await page.click('#detail-pane [data-role="detail-back"]');
  await page.waitForSelector('#detail-pane[data-kind="day"]');
  // Calendario: el día elegido se muestra en el panel
  await page.click('#tab-calendar');
  const target = await plus(page, d, 2);
  await page.click(`#cal-grid [data-date="${target}"]`);
  await page.waitForFunction(() => /Parcial/.test(document.querySelector('#detail-pane [data-role="detail-list"]').textContent));
  assert.match(await page.locator('#detail-pane [data-role="detail-title"]').innerText(), /\d/);
  // Flechas verticales en la navegación lateral
  await page.focus('#tab-calendar');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.getAttribute('#tab-radar', 'aria-selected'), 'true');
  noErrors(errors);
  await context.close();
});

test('bloque 1: móvil (390 px): compacto, sin panel de detalle y el editor se abre al elegir', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 } });
  assert.equal(await page.getAttribute('#shell', 'data-layout'), 'compact');
  assert.equal(await page.getAttribute('#tabbar', 'aria-orientation'), 'horizontal');
  assert.equal(await page.locator('#detail-pane').isHidden(), true);
  const d = await today(page);
  await act(page, 'saveEvent', EVENT('b', { date: await plus(page, d, 1) }));
  await page.click('#tab-radar');
  await page.locator('#radar-list > li [data-role="open"]').first().click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  // Cambiar el tamaño de la ventana cambia el diseño sin recargar
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.waitForFunction(() => document.getElementById('shell').dataset.layout === 'regular');
  noErrors(errors);
  await context.close();
});

test('bloque 2: atajos de teclado: n, /, t, 1-4, flechas, ?, Esc y nada mientras se escribe', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 1280, height: 800 } });
  const open = (id) => page.waitForSelector(`#${id}[data-state="open"]`);
  const closed = (id) => page.waitForFunction((i) => document.getElementById(i).hidden, id);
  await page.keyboard.press('n');
  await open('sheet-quickadd');
  // escribiendo en el título, «n» y «/» son letras normales
  await page.keyboard.type('nota / 1');
  assert.equal(await page.inputValue('#form-quickadd [name="title"]'), 'nota / 1');
  assert.equal(await page.locator('#sheet-search').isHidden(), true);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet-confirm[data-state="open"]'); // hay cambios: pide confirmación
  await page.click('#sheet-confirm [data-role="confirm"]');
  await closed('sheet-quickadd');
  await page.waitForFunction(() => document.getElementById('sheet-confirm').hidden);
  await page.keyboard.press('/');
  await open('sheet-search');
  await page.keyboard.press('Escape');
  await closed('sheet-search');
  await page.keyboard.press('?');
  await open('sheet-shortcuts');
  assert.ok((await page.locator('#shortcuts-list > li').count()) >= 8);
  await page.keyboard.press('n');
  assert.equal(await page.locator('#sheet-quickadd').isHidden(), true, 'con un sheet abierto los atajos no actúan');
  await page.keyboard.press('?');
  await closed('sheet-shortcuts');
  await page.keyboard.press('3');
  assert.equal(await page.getAttribute('#tab-radar', 'aria-selected'), 'true');
  await page.keyboard.press('2');
  assert.equal(await page.getAttribute('#tab-calendar', 'aria-selected'), 'true');
  const d = await today(page);
  await page.click('#tab-calendar'); // el foco vuelve al cuerpo para las flechas
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(async () => (await import('/js/state/store.js')).state.ui.selectedDate), await plus(page, d, 1));
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(async () => (await import('/js/state/store.js')).state.ui.selectedDate), await plus(page, d, 8));
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('t');
  assert.equal(await page.evaluate(async () => (await import('/js/state/store.js')).state.ui.selectedDate), d);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('1');
  assert.equal(await page.getAttribute('#tab-today', 'aria-selected'), 'true');
  // Esc cierra el evento del panel de detalle
  await act(page, 'saveEvent', EVENT('k', { date: await plus(page, d, 3) }));
  await page.click('#tab-radar');
  await page.locator('#radar-list > li [data-role="open"]').first().click();
  await page.waitForSelector('#detail-pane[data-kind="event"]');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Escape');
  await page.waitForSelector('#detail-pane[data-kind="day"]');
  noErrors(errors);
  await context.close();
});

test('bloque 2: el botón de ayuda de atajos solo aparece con puntero fino', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 1280, height: 800 } });
  assert.equal(await page.getAttribute('html', 'data-pointer'), 'fine');
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="appearance"]');
  await page.click('#btn-shortcuts');
  await page.waitForSelector('#sheet-shortcuts[data-state="open"]');
  noErrors(errors);
  await context.close();
});

test('bloque 3: semana: bloques proporcionales (--start/--span), carriles, todo el día, línea de ahora y navegación', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 1280, height: 900 }, query: '?now=2031-05-07T12:00' });
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-07', time: '10:00', endTime: '11:30' }));
  await act(page, 'saveEvent', EVENT('b', { title: 'Dos', date: '2031-05-07', time: '11:00', endTime: '12:00', categoryId: 'cat-personal' }));
  await act(page, 'saveEvent', EVENT('c', { title: 'Todo', date: '2031-05-07', time: null }));
  await act(page, 'saveEvent', EVENT('d', { title: 'Sig', date: '2031-05-14', time: '09:00' }));
  await page.click('#tab-calendar');
  assert.equal(await page.getAttribute('#panel-calendar', 'data-calview'), 'month');
  assert.equal(await page.locator('#week-view').isHidden(), true);
  await page.click('#cal-view [data-value="week"]');
  await page.waitForSelector('#week-view:not([hidden])');
  assert.equal(await page.locator('#month-view').isHidden(), true);
  assert.equal(await page.locator('#week-days > li').count(), 7);
  assert.equal(await page.locator('#cal-title').innerText(), '5 may – 11 may 2031');
  const day = page.locator('#week-days > li[data-date="2031-05-07"]');
  assert.equal(await day.getAttribute('data-state'), 'today');
  const props = (loc) => loc.evaluate((el) => ({ start: el.style.getPropertyValue('--start'), span: el.style.getPropertyValue('--span'), lane: el.style.getPropertyValue('--lane'), lanes: el.style.getPropertyValue('--lanes') }));
  assert.deepEqual(await props(day.locator('[data-role="slots"] > li', { hasText: 'Uno' })), { start: '180', span: '90', lane: '0', lanes: '2' });
  assert.deepEqual(await props(day.locator('[data-role="slots"] > li', { hasText: 'Dos' })), { start: '240', span: '60', lane: '1', lanes: '2' });
  assert.equal(await day.locator('[data-role="allday"] > li').count(), 1);
  assert.equal((await props(day.locator('[data-role="now"]'))).start, String(12 * 60 - 7 * 60));
  assert.equal(await day.locator('[data-role="now"]').isVisible(), true);
  assert.equal(await page.locator('#week-days > li[data-date="2031-05-08"] [data-role="now"]').isHidden(), true);
  // abrir el editor desde un bloque
  await day.locator('[data-role="slots"] > li', { hasText: 'Uno' }).locator('[data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#sheet-event [data-role="close"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').hidden);
  // navegación por semanas y atajos
  await page.click('#cal-next');
  assert.equal(await page.locator('#cal-title').innerText(), '12 may – 18 may 2031');
  assert.equal(await page.locator('#week-days li[data-date="2031-05-14"] [data-role="slots"] > li').count(), 1);
  await page.keyboard.press('PageUp');
  assert.equal(await page.locator('#cal-title').innerText(), '5 may – 11 may 2031');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('m');
  await page.waitForSelector('#month-view:not([hidden])');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('w');
  await page.waitForSelector('#week-view:not([hidden])');
  // seleccionar un día desde su cabecera lo marca y lo lleva al panel de detalle
  await page.click('#week-days li[data-date="2031-05-09"] [data-role="day-head"]');
  assert.equal(await page.locator('#week-days li[data-date="2031-05-09"]').getAttribute('data-selected'), 'true');
  assert.match(await page.locator('#detail-pane [data-role="detail-title"]').innerText(), /9 de mayo/);
  noErrors(errors);
  await context.close();
});

test('bloque 3: en móvil la semana es una agenda vertical por días (mismo DOM)', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-07', time: '10:00', endTime: '11:30' }));
  await page.click('#tab-calendar');
  await page.click('#cal-view [data-value="week"]');
  await page.waitForSelector('#week-view:not([hidden])');
  const boxes = await page.locator('#week-days > li').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  assert.deepEqual([...boxes].sort((a, b) => a - b), boxes, 'los días van uno debajo de otro');
  assert.equal(await page.locator('#week-hours').isHidden(), true, 'sin columna de horas en móvil');
  assert.equal(new Set(boxes.map((b) => Math.round(b))).size, 7);
  noErrors(errors);
  await context.close();
});

/** Toque real (CDP): arranca en (x0,y0) y se mueve en pasos hasta (x1,y1). */
async function touchDrag(page, context, from, to, { steps = 6, release = true } = {}) {
  const cdp = await context.newCDPSession(page);
  const point = (p) => [{ x: p.x, y: p.y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from) });
  for (let i = 1; i <= steps; i += 1) {
    const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(p) });
  }
  if (!release) return cdp; // el llamador sigue moviendo y suelta él
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  return null;
}
const center = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
};

test('bloque 4: deslizar una fila (táctil) a la derecha completa y a la izquierda borra, con Deshacer', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00', hasTouch: true });
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-09' }));
  await act(page, 'saveEvent', EVENT('b', { title: 'Dos', date: '2031-05-10' }));
  await page.click('#tab-radar');
  const rowA = page.locator('#radar-list > li[data-swipe]', { hasText: 'Uno' }).first();
  await rowA.waitFor();
  assert.equal(await rowA.getAttribute('data-swipe'), 'none');

  const { x, y, box } = await center(rowA);
  await touchDrag(page, context, { x: x - 60, y }, { x: x + 120, y });
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.find((m) => m.id === 'a').status === 'done');
  await page.waitForSelector('#toast [data-role="action"]:not([hidden])');
  assert.equal(await page.locator('#toast [data-role="action"]').textContent(), 'Deshacer');
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.find((m) => m.id === 'a').status === 'pending');
  assert.equal(await page.locator('li[data-swipe][data-swiping]').count(), 0, 'sin estado de arrastre residual');

  const rowB = page.locator('#radar-list > li[data-swipe]', { hasText: 'Dos' }).first();
  await rowB.waitFor();
  await page.waitForTimeout(350);
  const b = await center(rowB);
  await touchDrag(page, context, { x: b.x + 100, y: b.y }, { x: b.x - 120, y: b.y });
  await page.waitForFunction(async () => !(await import('/js/state/store.js')).state.events.some((m) => m.id === 'b'));
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.some((m) => m.id === 'b'));
  assert.ok(box.width > 0);
  noErrors(errors);
  await context.close();
});

test('bloque 4: un gesto corto o vertical no ejecuta nada y el clic posterior al deslizar no abre el editor', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00', hasTouch: true });
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-09' }));
  await page.click('#tab-radar');
  const row = page.locator('#radar-list > li[data-swipe]', { hasText: 'Uno' }).first();
  await row.waitFor();
  const { x, y } = await center(row);
  await touchDrag(page, context, { x, y }, { x: x + 30, y });
  await touchDrag(page, context, { x, y }, { x: x + 4, y: y + 60 });
  assert.equal((await read(page, 'events')).find((m) => m.id === 'a').status, 'pending');
  assert.equal(await page.locator('#sheet-event[data-state="open"]').count(), 0);
  noErrors(errors);
  await context.close();
});

test('bloque 4: botones equivalentes (completar y borrar/saltar) con Deshacer; recurrente solo salta esa ocurrencia', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 1200, height: 800 }, query: '?now=2031-05-07T12:00' });
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-09' }));
  await act(page, 'saveEvent', EVENT('r', { title: 'Repite', date: '2031-05-08', repeat: { freq: 'weekly', every: 1, until: null } }));
  await page.click('#tab-radar');
  const rowA = page.locator('#radar-list > li[data-swipe]', { hasText: 'Uno' }).first();
  await rowA.hover();
  await rowA.locator('[data-role="swipe-done"]').click();
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.find((m) => m.id === 'a').status === 'done');
  await rowA.hover();
  await rowA.locator('[data-role="swipe-delete"]').click();
  await page.waitForFunction(async () => !(await import('/js/state/store.js')).state.events.some((m) => m.id === 'a'));
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.some((m) => m.id === 'a'));

  const before = (await read(page, 'exceptions')).length;
  const rowR = page.locator('#radar-list > li[data-swipe][data-repeat="yes"]').first();
  await rowR.hover();
  assert.equal((await rowR.locator('[data-role="swipe-delete-label"]').textContent()).trim(), 'Saltar');
  await rowR.locator('[data-role="swipe-delete"]').click();
  await page.waitForFunction(async (n) => (await import('/js/state/store.js')).state.exceptions.length === n + 1, before);
  assert.ok((await read(page, 'events')).some((m) => m.id === 'r'), 'el evento base sigue existiendo');
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async (n) => (await import('/js/state/store.js')).state.exceptions.length === n, before);
  noErrors(errors);
  await context.close();
});

test('bloque 4: arrastrar un sheet desde el tirador lo cierra; un arrastre corto vuelve; con cambios pide confirmación', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00', hasTouch: true });
  await page.click('#fab-add');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  await page.waitForTimeout(450);
  const grabber = page.locator('#sheet-quickadd [data-slot="grabber"]');
  const g = await center(grabber);

  await touchDrag(page, context, { x: g.x, y: g.y }, { x: g.x, y: g.y + 30 });
  await page.waitForFunction(() => document.querySelector('#sheet-quickadd').dataset.dragging === undefined);
  assert.equal(await page.locator('#sheet-quickadd[data-state="open"]').count(), 1, 'arrastre corto: vuelve');
  await page.waitForTimeout(450);

  await touchDrag(page, context, { x: g.x, y: g.y }, { x: g.x, y: g.y + 380 });
  await page.waitForSelector('#sheet-quickadd[data-state="closed"], #sheet-quickadd[hidden]', { state: 'attached' });

  await page.click('#fab-add');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  await page.waitForTimeout(450);
  await page.fill('#sheet-quickadd input[name="title"]', 'Algo');
  const g2 = await center(page.locator('#sheet-quickadd [data-slot="grabber"]'));
  await touchDrag(page, context, { x: g2.x, y: g2.y }, { x: g2.x, y: g2.y + 380 });
  await page.waitForSelector('#sheet-confirm[data-state="open"]');
  noErrors(errors);
  await context.close();
});

test('bloque 5: tirar para sincronizar: pulling, ready, syncing y vuelta; sin conexión no hace nada', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?sync=idle', hasTouch: true });
  const state = () => page.getAttribute('#pull-sync', 'data-state');
  assert.equal(await state(), 'idle');
  const cdp = await touchDrag(page, context, { x: 195, y: 300 }, { x: 195, y: 340 }, { release: false });
  await page.waitForFunction(() => document.getElementById('pull-sync').dataset.state === 'pulling');
  assert.equal(await page.evaluate(() => document.getElementById('pull-sync').hidden), false);
  assert.ok(Number(await page.evaluate(() => document.getElementById('pull-sync').style.getPropertyValue('--pull'))) > 0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 560, id: 1 }] });
  await page.waitForFunction(() => document.getElementById('pull-sync').dataset.state === 'ready');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForFunction(() => document.getElementById('pull-sync').dataset.state === 'syncing');
  await page.waitForSelector('#toast[data-state="open"]');
  assert.match(await page.locator('#toast [data-role="text"]').textContent(), /Simulación/);
  await page.waitForFunction(() => document.getElementById('pull-sync').dataset.state === 'idle');
  assert.equal(await page.evaluate(() => document.getElementById('pull-sync').hidden), true);

  // Soltar antes del umbral cancela.
  await touchDrag(page, context, { x: 195, y: 300 }, { x: 195, y: 340 });
  await page.waitForFunction(() => document.getElementById('pull-sync').dataset.state === 'idle');
  noErrors(errors);
  await context.close();

  const off = await app.newPage({ viewport: { width: 390, height: 800 }, hasTouch: true });
  await touchDrag(off.page, off.context, { x: 195, y: 300 }, { x: 195, y: 560 });
  assert.equal(await off.page.getAttribute('#pull-sync', 'data-state'), 'idle');
  assert.equal(await off.page.evaluate(() => document.getElementById('pull-sync').hidden), true, 'desconectada: no hay gesto');
  noErrors(off.errors);
  await off.context.close();
});

test('bloque 5: estado de conflicto de sincronización en #sync-status y <html data-sync>', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?sync=conflict' });
  assert.equal(await page.getAttribute('html', 'data-sync'), 'conflict');
  assert.equal(await page.getAttribute('#sync-status', 'data-state'), 'conflict');
  assert.equal((await page.locator('#sync-status [data-role="label"]').textContent()).trim(), 'Conflicto');
  noErrors(errors);
  await context.close();
});

test('bloque 6: tema Auto sigue prefers-color-scheme, acento y densidad persisten y se aplican al arrancar', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 } });
  const attr = (name) => page.evaluate((n) => document.documentElement.getAttribute(n), name);
  await page.click('#tab-settings');
  await page.click('[data-target="appearance"]');
  await page.click('#theme-options [data-value="auto"]');
  await page.waitForFunction(() => !document.getElementById('theme-auto').hidden);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'paper');
  await page.click('#theme-auto-light [data-value="sand"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'sand');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'obsidian');
  assert.equal(await page.getAttribute('#meta-theme-color', 'content'), await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()));

  await page.click('#accent-options [data-value="teal"]');
  await page.click('#density-options [data-value="compact"]');
  assert.equal(await attr('data-accent'), 'teal');
  assert.equal(await attr('data-density-mode'), 'compact');
  const accentColor = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  assert.equal(accentColor, '#4cd9cb');

  // Recarga: el atributo está puesto ANTES de que arranque la app (sin parpadeo) y se conserva.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      window.__early = [document.documentElement.dataset.theme, document.documentElement.dataset.accent, document.documentElement.dataset.densityMode];
    });
  });
  await page.reload();
  await page.waitForFunction(() => window.__booted === true);
  assert.deepEqual(await page.evaluate(() => window.__early), ['obsidian', 'teal', 'compact']);
  noErrors(errors);
  await context.close();
});

test('bloque 7: onboarding: 3 pasos con salto, se muestra una sola vez y lleva a crear o a cargar ejemplos', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, onboarded: false });
  await page.waitForSelector('#sheet-onboarding[data-state="open"]');
  assert.equal(await page.getAttribute('#sheet-onboarding', 'data-step'), '1');
  assert.equal(await page.locator('#sheet-onboarding [data-role="back"]').isHidden(), true);
  await page.click('#sheet-onboarding [data-role="next"]');
  assert.equal(await page.getAttribute('#sheet-onboarding', 'data-step'), '2');
  await page.click('#onboarding-term [data-value="Q2"]');
  assert.equal((await read(page, 'prefs')).activeTerm, 'Q2');
  await page.click('#sheet-onboarding [data-role="next"]');
  assert.equal(await page.getAttribute('#sheet-onboarding', 'data-step'), '3');
  assert.equal(await page.locator('#sheet-onboarding [data-role="next"]').isHidden(), true);
  await page.click('#sheet-onboarding [data-role="back"]');
  assert.equal(await page.getAttribute('#sheet-onboarding', 'data-step'), '2');
  await page.click('#sheet-onboarding [data-role="skip"]');
  await page.waitForSelector('#sheet-onboarding[data-state="closed"], #sheet-onboarding[hidden]', { state: 'attached' });
  assert.equal(await page.evaluate(() => localStorage.getItem('dashboard.onboarded')), '1');
  await page.reload();
  await page.waitForFunction(() => window.__booted === true);
  assert.equal(await page.locator('#sheet-onboarding[data-state="open"]').count(), 0, 'no vuelve a salir');
  noErrors(errors);
  await context.close();

  const create = await app.newPage({ viewport: { width: 390, height: 800 }, onboarded: false });
  await create.page.waitForSelector('#sheet-onboarding[data-state="open"]');
  await create.page.click('#sheet-onboarding [data-role="next"]');
  await create.page.click('#sheet-onboarding [data-role="next"]');
  await create.page.click('#btn-onboarding-create');
  await create.page.waitForSelector('#sheet-quickadd[data-state="open"]');
  noErrors(create.errors);
  await create.context.close();

  const seeded = await app.newPage({ viewport: { width: 390, height: 800 }, onboarded: false });
  await seeded.page.waitForSelector('#sheet-onboarding[data-state="open"]');
  await seeded.page.click('#sheet-onboarding [data-role="next"]');
  await seeded.page.click('#sheet-onboarding [data-role="next"]');
  await seeded.page.click('#btn-onboarding-seed');
  await seeded.page.waitForFunction(async () => (await import('/js/state/store.js')).state.subjects.length > 0);
  await seeded.page.waitForSelector('#sheet-onboarding[data-state="closed"], #sheet-onboarding[hidden]', { state: 'attached' });
  noErrors(seeded.errors);
  await seeded.context.close();

  // Con datos previos no se muestra y queda marcado como visto.
  const used = await app.newPage({ viewport: { width: 390, height: 800 }, onboarded: false });
  await act(used.page, 'saveEvent', EVENT('a', { date: '2031-05-09' }));
  await used.page.reload();
  await used.page.waitForFunction(() => window.__booted === true);
  assert.equal(await used.page.locator('#sheet-onboarding[data-state="open"]').count(), 0);
  assert.equal(await used.page.evaluate(() => localStorage.getItem('dashboard.onboarded')), '1');
  noErrors(used.errors);
  await used.context.close();
});

test('bloque 8: Hoy: franja de 3 KPIs (eventos, evento importante con cuenta atrás, racha) y semana de gimnasio', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  const kpi = (name) => page.locator(`#kpi-strip [data-kpi="${name}"]`);
  // Vacío: 0 eventos, sin hitos, racha 0 y sin widget de gimnasio.
  assert.equal((await kpi('events').locator('[data-role="kpi-value"]').textContent()).trim(), '0');
  assert.equal(await kpi('important').getAttribute('data-state'), 'empty');
  assert.equal(await kpi('gym').getAttribute('data-state'), 'empty');
  assert.equal(await page.evaluate(() => document.getElementById('gym-week').hidden), true);

  await act(page, 'saveEvent', EVENT('a', { title: 'Hoy uno', categoryId: 'cat-delivery', date: '2031-05-07' }));
  await act(page, 'saveEvent', EVENT('b', { title: 'Hoy dos', categoryId: 'cat-delivery', date: '2031-05-07', status: 'done' }));
  await act(page, 'saveEvent', EVENT('x', { title: 'Examen de Redes', categoryId: 'cat-exam', date: '2031-05-12' }));
  for (const weekday of [1, 2, 3, 4, 5]) await act(page, 'saveGymDay', { weekday, name: 'Torso', time: '18:00', rest: false });
  await act(page, 'setGymDone', '2031-05-05', true);
  await act(page, 'setGymDone', '2031-05-06', true);
  await page.waitForFunction(() => document.querySelector('#kpi-strip [data-kpi="gym"]').dataset.state === 'filled');

  assert.equal((await kpi('events').locator('[data-role="kpi-value"]').textContent()).trim(), '1/2');
  assert.equal(await kpi('important').getAttribute('data-state'), 'filled');
  assert.equal(await kpi('important').getAttribute('data-emphasis'), 'high');
  assert.equal((await kpi('important').locator('[data-role="kpi-value"]').textContent()).trim(), 'Examen de Redes');
  assert.ok((await kpi('important').locator('[data-role="kpi-label"]').textContent()).trim().length > 0);
  assert.equal((await kpi('gym').locator('[data-role="kpi-value"]').textContent()).trim(), '2');
  assert.equal(await kpi('gym').getAttribute('data-today'), 'pending');

  assert.equal(await page.evaluate(() => document.getElementById('gym-week').hidden), false);
  const days = await page.locator('#gym-week [data-role="gym-week-days"] > li').evaluateAll((els) => els.map((e) => [e.dataset.state, e.dataset.today ?? null]));
  assert.deepEqual(days, [['done', null], ['done', null], ['pending', 'yes'], ['pending', null], ['pending', null], ['rest', null], ['rest', null]]);
  assert.equal((await page.locator('#gym-week [data-role="gym-week-count"]').textContent()).trim(), '2/5');

  await kpi('important').locator('[data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  noErrors(errors);
  await context.close();
});

test('bloque 9: notas y estadísticas: anillo, barra de pesos, evolución, resumen del cuatrimestre y asistencia, sin colores en línea', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  await page.evaluate(async () => {
    const { generateSeed } = await import('/js/seed.js');
    const { now } = await import('/js/lib/clock.js');
    const store = await import('/js/state/store.js');
    const { prefs, ...data } = generateSeed(now());
    const subject = data.subjects.find((s) => s.term === prefs.activeTerm) ?? data.subjects[0];
    await store.replaceData(
      { ...data, subjects: [subject], blocks: data.blocks.filter((b) => b.subjectId === subject.id), events: [], exceptions: [], attendance: [] },
      { activeTerm: prefs.activeTerm },
    );
  });
  const info = await page.evaluate(async () => {
    const store = await import('/js/state/store.js');
    const subject = store.context().termSubjects[0];
    const cats = store.state.categories.filter((c) => c.graded);
    for (const [i, [title, weight, grade, date]] of [['Parcial', 30, 8, '2031-04-01'], ['Práctica', 20, 4, '2031-04-15'], ['Final', 50, null, '2031-06-20']].entries()) {
      await store.saveEvent({ id: `g${i}`, title, categoryId: cats[0].id, date, time: null, endTime: null, endDate: null, repeat: null, place: '', notes: '', status: 'pending', subjectId: subject.id, weight, grade, checklist: [] });
    }
    const block = store.state.blocks.find((b) => b.subjectId === subject.id);
    for (const [k, attended] of [[0, true], [1, true], [2, false]]) await store.setAttendance({ blockId: block.id, subjectId: subject.id, date: `2031-04-0${k + 1}` }, attended);
    return { subjectId: subject.id };
  });
  assert.ok(info.subjectId);
  await page.click('#tab-radar');
  await page.click('#grades-toggle');
  await page.waitForSelector('#grades-panel:not([hidden])');

  const card = page.locator('#grades-list > article').first();
  assert.equal(await card.locator('[data-chart="ring"]').count(), 1);
  assert.equal(await card.locator('[data-chart="weights"] [data-part="segment"]').count(), 3, 'dos hechos/pendientes + final');
  const states = await card.locator('[data-chart="weights"] [data-part="segment"]').evaluateAll((els) => els.map((e) => [e.dataset.state, e.dataset.level ?? null]));
  assert.deepEqual(states, [['graded', 'high'], ['graded', 'low'], ['pending', null]]);
  assert.equal(await card.locator('[data-chart="spark"] [data-part="dot"]').count(), 2);
  assert.equal(await card.locator('[data-chart="spark"] [data-part="line"]').count(), 1);
  const pct = await card.locator('[data-chart="ring"]').evaluate((el) => el.style.getPropertyValue('--pct'));
  assert.equal(pct, '32', 'acumulada 3,2 de 10');

  const summary = page.locator('#grades-summary');
  assert.equal(await summary.getAttribute('data-state'), 'filled');
  assert.equal(await summary.locator('[data-chart="ring"]').count(), 1);
  assert.equal(await page.evaluate(() => document.getElementById('attendance-title').hidden), false);
  assert.equal(await page.locator('#attendance-list > article').count(), 1);
  assert.equal(await page.locator('#attendance-list [data-role="rate"]').first().textContent(), '67 %');
  assert.equal(await page.locator('#attendance-list > article').first().getAttribute('data-level'), 'low');

  // Sin colores ni estilos en línea dentro de los SVG (solo la custom property --pct del anillo).
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('#grades-panel svg, #grades-panel svg *')].flatMap((el) => {
      const bad = [];
      for (const attr of ['fill', 'stroke', 'color', 'stop-color', 'class']) if (el.hasAttribute(attr)) bad.push(`${el.tagName}[${attr}]`);
      const style = el.getAttribute('style');
      if (style && !/^--pct: \d+;?$/.test(style.trim())) bad.push(`${el.tagName}[style=${style}]`);
      return bad;
    }),
  );
  assert.deepEqual(offenders, []);
  noErrors(errors);
  await context.close();
});

test('bloque 10: vacíos con ilustración y acción directa; la acción correcta según el contexto', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  // Hoy vacío: ilustración hidratada + acción que abre el alta rápida.
  assert.equal(await page.locator('#today-empty [data-slot="illustration"] svg.illustration use').count(), 1);
  assert.match(await page.getAttribute('#today-empty [data-slot="illustration"] use', 'href'), /#illu-empty-today$/);
  await page.click('#today-empty [data-role="action"]');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet-quickadd[data-state="closed"], #sheet-quickadd[hidden]', { state: 'attached' });

  // Próximos con evento pero filtrado a nada: «Quitar filtros»; sin eventos: «Nuevo».
  await page.click('#tab-radar');
  assert.equal(await page.getAttribute('#radar-empty [data-role="action"]', 'data-action'), 'create');
  await act(page, 'saveEvent', EVENT('a', { title: 'Uno', date: '2031-05-09' }));
  await page.evaluate(async () => (await import('/js/state/store.js')).setUi({ filterCategories: new Set(['no-existe']) }));
  await page.waitForFunction(() => !document.getElementById('radar-empty').hidden);
  assert.equal(await page.getAttribute('#radar-empty [data-role="action"]', 'data-action'), 'clear-filters');
  await page.click('#radar-empty [data-role="action"]');
  await page.waitForFunction(() => document.getElementById('radar-empty').hidden);
  assert.equal(await page.locator('#radar-list > li').count(), 1);

  // Ajustes: la acción del vacío sustituye al «Añadir» genérico (oculto) y abre el mismo editor.
  await page.click('#tab-settings');
  await page.click('[data-target="periods"]');
  assert.equal(await page.locator('#btn-add-period').isVisible(), false);
  await page.click('#periods-empty [data-role="action"]');
  await page.waitForSelector('#sheet-period[data-state="open"]');
  noErrors(errors);
  await context.close();
});

test('bloque 10: carga con esqueleto sin texto; al arrancar los paneles quedan ready y sin aria-busy', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 } });
  for (const id of ['panel-today', 'panel-calendar', 'panel-radar']) {
    assert.equal(await page.getAttribute(`#${id}`, 'data-state'), 'ready', id);
    assert.equal(await page.getAttribute(`#${id}`, 'aria-busy'), null, id);
    assert.equal(await page.locator(`#${id} > [data-role="skeleton"]`).count(), 1, `${id} tiene esqueleto`);
    assert.equal(await page.locator(`#${id} > [data-role="skeleton"]`).evaluate((el) => el.textContent.trim()), '', `${id}: esqueleto sin texto`);
    assert.equal(await page.locator(`#${id} > [data-role="skeleton"]`).evaluate((el) => getComputedStyle(el).display), 'none');
  }
  // Forzando data-state="loading" se ve el esqueleto y se oculta el contenido (salvo la cabecera).
  await page.evaluate(() => (document.getElementById('panel-today').dataset.state = 'loading'));
  assert.equal(await page.locator('#panel-today > [data-role="skeleton"]').evaluate((el) => getComputedStyle(el).display), 'flex');
  assert.equal(await page.locator('#kpi-strip').evaluate((el) => getComputedStyle(el).display), 'none');
  assert.equal(await page.locator('#panel-today > .view-header').first().isVisible(), true);
  noErrors(errors);
  await context.close();
});

test('bloque 11: marcadores del calendario y chips de categoría llevan data-shape derivado del color', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  await act(page, 'saveEvent', EVENT('s', { title: 'Forma', date: '2031-05-09' }));
  await page.click('#tab-calendar');
  await page.waitForSelector('[data-role="marker"][data-kind="event"]');
  const markers = await page.$$eval('[data-role="marker"][data-cat]', (els) => els.map((e) => [e.dataset.cat, e.dataset.shape]));
  assert.ok(markers.length >= 1);
  for (const [cat, shape] of markers) assert.ok(shape, `marcador cat ${cat} con forma`);
  const clip = await page.$eval('[data-role="marker"][data-kind="event"][data-shape]', (e) => getComputedStyle(e).clipPath);
  assert.notEqual(clip, 'none');
  // Chips de categoría (alta rápida): forma visible y misma forma para el mismo color.
  await page.keyboard.press('n');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  const chips = await page.$$eval('#qa-categories [data-role="root"][data-cat]', (els) => els.map((e) => [e.dataset.cat, e.dataset.shape, e.querySelector('[data-slot="shape"]').hidden]));
  assert.ok(chips.length >= 6);
  for (const [cat, shape, hidden] of chips) {
    assert.ok(shape, `chip cat ${cat} con forma`);
    assert.equal(hidden, false);
  }
  assert.ok(new Set(chips.map(([, shape]) => shape)).size >= 6);
  noErrors(errors);
  await context.close();
});

test('añadir rápido (botón ⚡): una línea en lenguaje natural crea el evento con fecha, hora y categoría; el «+» no cambia', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 }, query: '?now=2031-05-07T12:00' });
  const plus = await page.locator('#fab-add').boundingBox();
  const quick = await page.locator('#fab-quick').boundingBox();
  assert.ok(quick.x < plus.x, 'el botón rápido está en el lado opuesto');
  assert.ok(quick.x + quick.width <= plus.x, 'no se solapan');
  await page.click('#fab-add');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  assert.equal(await page.locator('#sheet-natural').isVisible(), false);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet-quickadd[data-state="closed"], #sheet-quickadd[hidden]', { state: 'attached' });

  await page.click('#fab-quick');
  await page.waitForSelector('#sheet-natural[data-state="open"]');
  assert.equal(await page.getAttribute('#sheet-natural', 'data-result'), 'idle');
  await page.fill('#form-natural [name="text"]', 'práctica de coche mañana a la 1:30');
  assert.equal(await page.getAttribute('#sheet-natural', 'data-result'), 'ready');
  assert.equal(await page.textContent('#sheet-natural [data-role="natural-title"]'), 'Práctica de coche');
  assert.equal(await page.textContent('#sheet-natural [data-role="natural-when"]'), 'Mañana · 13:30');
  await page.press('#form-natural [name="text"]', 'Enter');
  await page.waitForSelector('#sheet-natural[data-state="closed"], #sheet-natural[hidden]', { state: 'attached' });
  const [event] = await read(page, 'events');
  assert.deepEqual([event.title, event.date, event.time], ['Práctica de coche', '2031-05-08', '13:30']);
  assert.ok(event.categoryId);
  assert.match(await page.textContent('#toast [data-role="text"]'), /Añadido: Práctica de coche · Mañana · 13:30/);

  // Sin nada reconocible: va a la bandeja (sin fecha). Vacío: avisa y no guarda.
  await page.click('#fab-quick');
  await page.waitForSelector('#sheet-natural[data-state="open"]');
  await page.click('#sheet-natural [data-role="submit"]');
  assert.equal(await page.locator('#sheet-natural [data-role="error"]').isVisible(), true);
  await page.fill('#form-natural [name="text"]', 'comprar pan');
  await page.press('#form-natural [name="text"]', 'Enter');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.length === 2);
  const pan = (await read(page, 'events')).find((e) => e.title === 'Comprar pan');
  assert.ok(pan);
  assert.equal(pan.date, null);
  await page.click('#toast [data-role="action"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.events.length === 1);
  noErrors(errors);
  await context.close();
});
