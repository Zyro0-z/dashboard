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
