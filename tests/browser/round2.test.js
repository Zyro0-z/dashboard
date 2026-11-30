// Navegador (Chromium): humo de las funciones de la Ronda 2. Cada prueba exige cero errores de consola.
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
const openSettings = async (page, target) => {
  await page.click('#tab-settings');
  await page.click(`#settings [data-role="row"][data-target="${target}"]`);
};
const noErrors = (errors) => assert.deepEqual(errors, []);

test('CC-035: papelera: lista lo borrado, restaura y vacía', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await act(page, 'saveEvent', EVENT('e1', { title: 'Borrable' }));
  await act(page, 'saveEvent', EVENT('e2', { title: 'Otro' }));
  await act(page, 'deleteEvent', 'e1');
  await act(page, 'deleteEvent', 'e2');
  await openSettings(page, 'trash');
  await page.waitForSelector('#trash-list > li');
  assert.equal(await page.locator('#trash-list > li').count(), 2);
  await page.locator('#trash-list > li', { hasText: 'Borrable' }).locator('[data-role="restore"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#trash-list > li').length === 1);
  assert.equal((await read(page, 'events')).length, 1);
  await page.click('#btn-empty-trash');
  await page.click('#sheet-confirm [data-role="confirm"]');
  await page.waitForFunction(() => !document.getElementById('trash-empty').hidden);
  noErrors(errors);
  await context.close();
});

test('CC-037/039/040: recurrente (saltar una ocurrencia), varios días y sin fecha desde el formulario', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const today = await page.evaluate(async () => (await import('/js/lib/clock.js')).now().date);
  const plus = (n) => page.evaluate(async ([d, k]) => (await import('/js/lib/dates.js')).addDays(d, k), [today, n]);
  await act(page, 'saveEvent', EVENT('w', { title: 'Semanal', date: await plus(1), repeat: { freq: 'weekly', every: 1, until: null } }));
  await act(page, 'saveEvent', EVENT('t', { title: 'Viaje', date: await plus(2), endDate: await plus(4) }));
  await page.click('#tab-radar');
  const rows = page.locator('#radar-list > li');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 2, 'una fila por evento (la recurrente solo con su próxima vez)');
  await rows.filter({ hasText: 'Semanal' }).locator('[data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#sheet-event [data-role="more"]');
  assert.equal(await page.locator('#form-event [data-role="occurrence"]').isVisible(), true);
  await page.click('#form-event [data-role="occ-skip"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').dataset.state !== 'open');
  const skipped = await read(page, 'exceptions');
  assert.deepEqual(skipped.map((x) => [x.eventId, x.kind]), [['w', 'cancel']]);
  assert.equal(await page.locator('#radar-list > li', { hasText: 'Semanal' }).locator('[data-slot="time"]').first().textContent() !== '', true);
  // El «Viaje» ocupa 3 días en el calendario.
  assert.equal(await page.evaluate(async ([a, b]) => {
    const { eventViewsOn } = await import('/js/lib/events.js');
    const s = (await import('/js/state/store.js')).state;
    return [a, b].map((d) => eventViewsOn(d, s.events, s.exceptions).some((v) => v.id === 't'));
  }, [await plus(3), await plus(4)]).then((r) => r.every(Boolean)), true);
  // Sin fecha: desde el formulario.
  await rows.filter({ hasText: 'Viaje' }).locator('[data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#form-event [data-role="undated-switch"]');
  assert.equal(await page.locator('#form-event [data-role="dated-fields"]').isVisible(), false);
  await page.click('#sheet-event [data-role="submit"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').dataset.state !== 'open');
  const viaje = (await read(page, 'events')).find((e) => e.id === 't');
  assert.deepEqual([viaje.date, viaje.endDate, viaje.repeat], [null, null, null]);
  noErrors(errors);
  await context.close();
});

test('CC-040: bandeja: Quick Add «Sin fecha», filtro en Próximos y asignar fecha', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await page.click('#tab-radar');
  await page.click('#fab-add');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  await page.fill('#form-quickadd [name="title"]', 'Pendiente');
  await page.click('#form-quickadd [data-group="shortcut"][data-value="none"]');
  assert.equal(await page.locator('#form-quickadd [data-role="time-row"]').isVisible(), false);
  await page.click('#sheet-quickadd [data-role="submit"]');
  await page.waitForFunction(() => document.getElementById('sheet-quickadd').dataset.state !== 'open');
  const [saved] = await read(page, 'events');
  assert.deepEqual([saved.title, saved.date, saved.time], ['Pendiente', null, null]);
  assert.equal(await page.locator('#radar-list > li').count(), 0, 'no sale en la lista con fechas');
  await page.click('#radar-scope [data-value="inbox"]');
  await page.waitForSelector('#radar-list > li');
  assert.equal(await page.locator('#radar-scope [data-role="inbox-count"]').textContent(), '1');
  await page.locator('#radar-list > li [data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#form-event [data-role="undated-switch"]');
  await page.fill('#form-event [name="date"]', '2031-06-15');
  await page.click('#sheet-event [data-role="submit"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').dataset.state !== 'open');
  assert.equal((await read(page, 'events'))[0].date, '2031-06-15');
  assert.equal(await page.locator('#radar-list > li').count(), 0, 'ya no está en la bandeja');
  noErrors(errors);
  await context.close();
});

test('CC-043: duplicar, guardar plantilla y crear desde plantilla en Quick Add', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const soon = await page.evaluate(async () => (await import('/js/lib/dates.js')).addDays((await import('/js/lib/clock.js')).now().date, 2));
  await act(page, 'saveEvent', EVENT('e1', { title: 'ITV', date: soon, categoryId: 'cat-driving', time: '10:00', endTime: '11:00', place: 'Taller' }));
  await page.click('#tab-radar');
  await page.locator('#radar-list > li [data-role="open"]').first().click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  await page.click('#sheet-event [data-role="duplicate"]');
  await page.waitForFunction(() => document.querySelectorAll('#radar-list > li').length === 2);
  assert.equal((await read(page, 'events')).length, 2);
  await page.click('#sheet-event [data-role="save-template"]');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.templates.length === 1);
  await page.click('#sheet-event [data-role="close"]');
  await page.waitForFunction(() => document.getElementById('sheet-event').dataset.state !== 'open');
  await page.click('#fab-add');
  await page.waitForSelector('#sheet-quickadd[data-state="open"]');
  await page.click('#qa-templates [data-role="root"]');
  assert.equal(await page.inputValue('#form-quickadd [name="title"]'), 'ITV');
  await page.click('#sheet-quickadd [data-role="submit"]');
  await page.waitForFunction(() => document.getElementById('sheet-quickadd').dataset.state !== 'open');
  const made = (await read(page, 'events')).filter((e) => e.title === 'ITV' && e.place === 'Taller' && e.time === '10:00' && e.endTime === '11:00');
  assert.equal(made.length, 3);
  noErrors(errors);
  await context.close();
});

test('CC-038: importar .ics: vista previa con recuentos, duplicados por UID y nada ejecutado', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:a@x', 'SUMMARY:Reunion', 'DTSTART:20310601T090000', 'DTEND:20310601T100000', 'CATEGORIES:Examen', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b@x', 'SUMMARY:<img src=x onerror=window.__pwned=1>', 'DTSTART;VALUE=DATE:20310610', 'DTEND;VALUE=DATE:20310613', 'RRULE:FREQ=YEARLY', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:c@x', 'SUMMARY:Cancelada', 'DTSTART:20310601T090000', 'STATUS:CANCELLED', 'END:VEVENT',
    'END:VCALENDAR', '',
  ].join('\r\n');
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="data"]');
  await page.setInputFiles('#input-import-ics', { name: 'cal.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
  await page.waitForSelector('#sheet-ics[data-state="open"]');
  const counts = await page.$$eval('#sheet-ics [data-role="ics-counts"] > [data-kind]', (rows) => Object.fromEntries(rows.map((r) => [r.dataset.kind, r.querySelector('[data-role="value"]').textContent])));
  assert.deepEqual([counts.events, counts.cancelled, counts.recurring, counts.multi], ['2', '1', '1', '1']);
  await page.click('#sheet-ics [data-role="confirm"]');
  await page.waitForFunction(() => document.getElementById('sheet-ics').dataset.state !== 'open');
  const events = await read(page, 'events');
  assert.equal(events.length, 2);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  // Segunda importación del mismo archivo: todo son duplicados, nada que importar.
  await page.setInputFiles('#input-import-ics', { name: 'cal.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
  await page.waitForSelector('#sheet-ics[data-state="open"]');
  assert.equal(await page.locator('#sheet-ics [data-role="confirm"]').isDisabled(), true);
  assert.equal(await page.locator('#sheet-ics[data-state="open"]').getAttribute('data-state'), 'open');
  noErrors(errors);
  await context.close();
});

test('CC-044: festivos precargados: ámbitos, sin duplicados y aparecen como excepciones', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="exceptions"]');
  await page.click('#btn-add-holidays');
  await page.waitForSelector('#sheet-holidays[data-state="open"]');
  await page.click('#hol-years [data-value="2026"]');
  await page.click('#sheet-holidays [data-group="holidayScope"][data-value="region"]');
  assert.equal(await page.locator('#sheet-holidays [data-role="holiday-new"]').textContent(), '9');
  await page.click('#sheet-holidays [data-role="confirm"]');
  await page.waitForFunction(() => document.getElementById('sheet-holidays').dataset.state !== 'open');
  assert.equal((await read(page, 'exceptions')).filter((x) => x.kind === 'holiday').length, 9);
  await page.click('#btn-add-holidays');
  await page.waitForSelector('#sheet-holidays[data-state="open"]');
  await page.click('#hol-years [data-value="2026"]');
  await page.click('#sheet-holidays [data-group="holidayScope"][data-value="region"]');
  assert.equal(await page.locator('#sheet-holidays [data-role="holiday-new"]').textContent(), '0');
  assert.equal(await page.locator('#sheet-holidays [data-role="confirm"]').isDisabled(), true);
  noErrors(errors);
  await context.close();
});

test('CC-045: periodo de exámenes: alta, aviso en Hoy y marca en el calendario', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const today = await page.evaluate(async () => (await import('/js/lib/clock.js')).now().date);
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="periods"]');
  await page.click('#periods-empty [data-role="action"]');
  await page.waitForSelector('#sheet-period[data-state="open"]');
  await page.fill('#form-period [name="name"]', 'Parciales');
  await page.fill('#form-period [name="start"]', today);
  await page.fill('#form-period [name="end"]', today);
  await page.click('#sheet-period [data-role="submit"]');
  await page.waitForFunction(() => document.getElementById('sheet-period').dataset.state !== 'open');
  assert.equal(await page.locator('#periods-list > li').count(), 1);
  await page.click('#tab-today');
  assert.equal(await page.locator('#today-period').isVisible(), true);
  assert.equal(await page.locator('#today-period [data-role="label"]').textContent(), 'Parciales');
  await page.click('#tab-calendar');
  assert.equal(await page.locator(`#cal-grid [data-date="${today}"]`).getAttribute('data-period'), 'yes');
  noErrors(errors);
  await context.close();
});

test('CC-021: archivar un cuatrimestre, ver el archivo y restaurarlo desde Ajustes', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await page.evaluate(async () => {
    const s = await import('/js/state/store.js');
    await s.saveSubject({ id: 's1', name: 'Calculo', code: 'CAL', color: 1, teacher: '', notes: '', term: 'Q1' });
    await s.saveSubject({ id: 's2', name: 'Fisica', code: 'FIS', color: 2, teacher: '', notes: '', term: 'Q2' });
    await s.saveBlock({ id: 'b1', subjectId: 's1', weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
  });
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="archive"]');
  await page.click('#archive-empty [data-role="action"]');
  await page.waitForSelector('#sheet-archive[data-state="open"]');
  await page.click('#arc-terms [data-value="Q1"]');
  assert.equal(await page.locator('#sheet-archive [data-role="archive-counts"] > [data-kind="subjects"] [data-role="value"]').textContent(), '1');
  await page.click('#sheet-archive [data-role="confirm"]');
  await page.waitForFunction(() => document.getElementById('sheet-archive').dataset.state !== 'open');
  await page.waitForSelector('#archive-list > li');
  assert.deepEqual((await read(page, 'subjects')).map((s) => s.id), ['s2']);
  await page.locator('#archive-list > li [data-role="restore"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#archive-list > li').length === 0);
  assert.deepEqual((await read(page, 'subjects')).map((s) => s.id).sort(), ['s1', 's2']);
  assert.equal((await read(page, 'blocks')).length, 1);
  noErrors(errors);
  await context.close();
});

test('CC-046: asistencia: Hoy no la muestra (agenda compacta); en el detalle del Calendario se marca (asistí, falté, quitar)', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage({ viewport: { width: 390, height: 800 } });
  await page.evaluate(async () => {
    const s = await import('/js/state/store.js');
    const { now } = await import('/js/lib/clock.js');
    const { isoWeekday } = await import('/js/lib/dates.js');
    await s.saveSubject({ id: 's1', name: 'Calculo', code: 'CAL', color: 1, teacher: '', notes: '', term: s.state.prefs.activeTerm });
    await s.saveBlock({ id: 'b1', subjectId: 's1', weekday: isoWeekday(now().date), start: '00:00', end: '23:59', room: '', type: 'theory' });
  });
  await page.click('#tab-today');
  await page.waitForSelector('#timeline > li');
  assert.equal(await page.locator('#timeline [data-role="attend"]:not([hidden])').count(), 0);
  await page.click('#tab-calendar');
  const button = page.locator('#cal-detail [data-role="attend"]');
  await button.waitFor();
  assert.equal(await button.getAttribute('data-attendance'), 'none');
  await button.click();
  await page.waitForFunction(() => document.querySelector('#cal-detail [data-role="attend"]').dataset.attendance === 'yes');
  await page.locator('#cal-detail [data-role="attend"]').click();
  await page.waitForFunction(() => document.querySelector('#cal-detail [data-role="attend"]').dataset.attendance === 'no');
  assert.equal((await read(page, 'attendance'))[0].attended, false);
  await page.locator('#cal-detail [data-role="attend"]').click();
  await page.waitForFunction(() => document.querySelector('#cal-detail [data-role="attend"]').dataset.attendance === 'none');
  assert.equal((await read(page, 'attendance')).length, 0);
  noErrors(errors);
  await context.close();
});

test('CC-050: racha y resumen semanal de gimnasio en Ajustes y en el bloque de Hoy', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await page.evaluate(async () => {
    const s = await import('/js/state/store.js');
    const { now } = await import('/js/lib/clock.js');
    const { isoWeekday } = await import('/js/lib/dates.js');
    const today = now().date;
    await s.saveGymDay({ weekday: isoWeekday(today), name: 'Pierna', time: '18:00', rest: false });
    await s.setGymDone(today, true);
  });
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="gym"]');
  assert.equal(await page.locator('#gym-summary [data-role="gym-streak"]').textContent(), '1');
  assert.equal(await page.locator('#gym-summary [data-role="gym-week"]').textContent(), '1/1');
  assert.equal(await page.locator('#gym-summary [data-role="gym-week-days"] > li').count(), 7);
  await page.click('#tab-today');
  assert.equal(await page.locator('#timeline [data-kind="gym"] [data-role="streak"]').textContent(), '1');
  noErrors(errors);
  await context.close();
});

test('CC-047: aviso de copia: sin copia reciente aparece en Hoy, se descarta y se configura en Datos', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  await act(page, 'saveEvent', EVENT('e1'));
  await page.click('#tab-today');
  await page.waitForFunction(() => !document.getElementById('backup-banner').hidden);
  assert.equal(await page.locator('#backup-banner [data-role="text"]').textContent(), 'Sin copia');
  await page.click('#backup-banner [data-role="dismiss"]');
  await page.waitForFunction(() => document.getElementById('backup-banner').hidden);
  // Desactivar el aviso desde Ajustes → Datos.
  await page.evaluate(() => localStorage.removeItem('dashboard.backupDismissed'));
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="data"]');
  await page.click('#backup-days [data-value="0"]');
  assert.equal((await page.evaluate(async () => (await import('/js/state/store.js')).state.prefs.backupDays)), 0);
  await page.click('#tab-today');
  assert.equal(await page.locator('#backup-banner').isHidden(), true);
  noErrors(errors);
  await context.close();
});

test('CC-036 fase 1: «Añadir al Calendario» exporta el .ics del evento con la alarma elegida', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const soon = await page.evaluate(async () => (await import('/js/lib/dates.js')).addDays((await import('/js/lib/clock.js')).now().date, 2));
  await act(page, 'saveEvent', EVENT('e1', { title: 'Cita', date: soon, time: '10:00' }));
  await page.click('#tab-settings');
  await page.click('#settings [data-role="row"][data-target="data"]');
  await page.click('#alarm-options [data-value="15"]');
  await page.click('#tab-radar');
  await page.locator('#radar-list > li [data-role="open"]').first().click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#sheet-event [data-role="add-calendar"]')]);
  const text = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
  assert.match(text, /BEGIN:VEVENT/);
  assert.match(text, /TRIGGER:-PT15M/);
  assert.equal((text.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  assert.match(download.suggestedFilename(), /^e1\.ics$/);
  noErrors(errors);
  await context.close();
});

test('CC-041: búsqueda global: sin acentos, marca el título y abre el editor encima', { skip: skip() }, async () => {
  const { page, context, errors } = await app.newPage();
  const soon = await page.evaluate(async () => (await import('/js/lib/dates.js')).addDays((await import('/js/lib/clock.js')).now().date, 3));
  await act(page, 'saveEvent', EVENT('e1', { title: 'Examen de cálculo', date: soon }));
  await act(page, 'saveEvent', EVENT('e2', { title: 'Cita médica', date: soon }));
  await page.click('#tab-today');
  await page.click('#btn-search');
  await page.waitForSelector('#sheet-search[data-state="open"]');
  assert.equal(await page.getAttribute('#sheet-search', 'data-result'), 'idle');
  await page.fill('#search-input', 'CALCULO');
  await page.waitForFunction(() => document.getElementById('sheet-search').dataset.result === 'results');
  assert.equal(await page.locator('#search-results > li').count(), 1);
  assert.equal(await page.locator('#search-results [data-mark="yes"]').textContent(), 'cálculo');
  await page.fill('#search-input', 'zzzz');
  await page.waitForFunction(() => document.getElementById('sheet-search').dataset.result === 'empty');
  await page.fill('#search-input', 'cita');
  await page.locator('#search-results > li [data-role="open"]').click();
  await page.waitForSelector('#sheet-event[data-state="open"]');
  assert.equal(await page.inputValue('#sheet-event input[name="title"]'), 'Cita médica');
  assert.equal(await page.locator('#sheet-search').getAttribute('data-state'), 'open', 'la búsqueda sigue debajo');
  noErrors(errors);
  await context.close();
});
