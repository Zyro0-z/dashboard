// Navegador (Chromium): hero «Siguiente» con el color de la asignatura (AG-015) e interruptor «Entreno» (AG-020).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp } from '../helpers/browser.js';

const app = await launchApp();
after(async () => {
  await app?.close();
});
const skip = () => (app ? false : 'Playwright/Chromium no disponible');

const act = (page, name, ...args) => page.evaluate(async ([n, a]) => {
  const mod = await import('/js/state/store.js');
  return mod[n](...a);
}, [name, args]);
const read = (page, key) => page.evaluate(async (k) => structuredClone((await import('/js/state/store.js')).state[k]), key);

test('AG-015: el hero de una clase lleva data-subject con el color de su asignatura; con otro tipo, no', { skip: skip() }, async () => {
  const { page, context } = await app.newPage({ query: '?now=2031-05-05T07:00' }); // lunes
  await act(page, 'saveSubject', { id: 's4', name: 'Estructuras de Datos', code: 'ED', color: 4, teacher: '', notes: '', term: 'Q1' });
  await act(page, 'saveSubject', { id: 's2', name: 'Física', code: 'FIS', color: 2, teacher: '', notes: '', term: 'Q1' });
  await act(page, 'saveBlock', { id: 'b1', subjectId: 's4', weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
  await page.evaluate(async () => (await import('/js/state/store.js')).setPref('activeTerm', 'Q1'));
  await page.waitForFunction(() => document.querySelector('#next-card')?.dataset.kind === 'class');
  assert.equal(await page.getAttribute('#next-card', 'data-subject'), '4');

  // Otra clase más cercana de otra asignatura: el color cambia con ella.
  await act(page, 'saveBlock', { id: 'b2', subjectId: 's2', weekday: 1, start: '08:00', end: '08:30', room: '', type: 'lab' });
  await page.waitForFunction(() => document.querySelector('#next-card')?.dataset.subject === '2');

  // Si lo siguiente es un evento, no queda color de asignatura pegado.
  await act(page, 'saveEvent', {
    id: 'e1', title: 'Entrega', categoryId: 'cat-exam', date: '2031-05-05', time: '07:30', endTime: null, place: '', notes: '',
    status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [],
  });
  await page.waitForFunction(() => document.querySelector('#next-card')?.dataset.kind === 'event');
  assert.equal(await page.getAttribute('#next-card', 'data-subject'), null);
  await context.close();
});

test('AG-020: el interruptor «Entreno» está encendido en los días de entreno y apagado en el de descanso', { skip: skip() }, async () => {
  const { page, context } = await app.newPage();
  await page.click('#tab-settings');
  await page.click('[data-role="row"][data-target="gym"]');
  const sw = (weekday) => page.locator(`#gym-routine > li[data-weekday="${weekday}"] [role="switch"]`);
  await page.waitForSelector('#gym-routine > li');
  assert.equal(await page.locator('#gym-routine > li[data-weekday="1"] [data-slot="label"]').textContent(), 'Entreno');
  assert.equal(await sw(1).getAttribute('aria-checked'), 'false', 'sin rutina guardada empieza en descanso');

  await sw(1).click(); // encender = entreno
  await page.locator('#gym-routine > li[data-weekday="1"] [data-role="name"]').fill('Pierna');
  await page.locator('#gym-routine > li[data-weekday="1"] [data-role="name"]').dispatchEvent('change');
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.gymRoutine.some((g) => g.weekday === 1 && !g.rest));
  const saved = (await read(page, 'gymRoutine')).find((g) => g.weekday === 1);
  assert.equal(saved.rest, false);
  await page.waitForSelector('#gym-routine > li[data-weekday="1"][data-state="training"] [role="switch"][aria-checked="true"]');
  assert.equal(await sw(1).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getAttribute('#gym-routine > li[data-weekday="1"]', 'data-state'), 'training');

  await sw(1).click(); // apagar = descanso
  await page.waitForFunction(async () => (await import('/js/state/store.js')).state.gymRoutine.find((g) => g.weekday === 1)?.rest === true);
  await page.waitForSelector('#gym-routine > li[data-weekday="1"][data-state="rest"] [role="switch"][aria-checked="false"]');
  assert.equal(await sw(1).getAttribute('aria-checked'), 'false');
  assert.equal(await page.getAttribute('#gym-routine > li[data-weekday="1"]', 'data-state'), 'rest');
  await context.close();
});
