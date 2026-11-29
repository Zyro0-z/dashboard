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
