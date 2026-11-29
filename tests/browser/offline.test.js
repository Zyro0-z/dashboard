// Navegador (Chromium) con Service Worker real: la app instalada arranca sin red y, si falta un módulo en la caché,
// muestra el aviso de arranque en vez de quedarse en blanco (port de tmp/pw-sw.mjs y pw-sw2.mjs de la auditoría).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp } from '../helpers/browser.js';

const app = await launchApp();
after(async () => {
  await app?.close();
});
const skip = () => (app ? false : 'Playwright/Chromium no disponible');

async function installed(query = '') {
  const result = await app.newPage({ query, serviceWorkers: 'allow' });
  const { page } = result;
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => {
    const names = await caches.keys();
    if (!names.length) return false;
    return (await (await caches.open(names[0])).keys()).length > 20;
  }, null, { timeout: 15_000 });
  return result;
}

const booted = (page) => page.evaluate(() => Boolean(document.getElementById('tabbar')) && document.body.dataset.bootError !== 'true' && window.__booted === true);

test('sin red, la app instalada recarga y arranca (con y sin parámetros)', { skip: skip() }, async () => {
  const { page, context } = await installed();
  await context.setOffline(true);
  for (const query of ['', '?now=2026-03-29T01:30', '?sync=idle']) {
    await page.goto(`${app.url}${query}`, { waitUntil: 'load' });
    await page.waitForSelector('#tabbar');
    await page.waitForFunction(() => window.__booted === true);
    assert.equal(await booted(page), true, query || '/');
  }
  await context.close();
});

test('CC-008: sin red y con un módulo ausente de la caché aparece el aviso de arranque con «Recargar»', { skip: skip() }, async () => {
  const { page, context } = await installed();
  await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys())[0]);
    await cache.delete(new URL('./js/lib/format.js', location.href).href);
  });
  await context.setOffline(true);
  await page.goto(app.url, { waitUntil: 'load' }).catch(() => {});
  await page.waitForSelector('#boot-error:not([hidden])', { timeout: 15_000 });
  assert.equal(await page.locator('#boot-error [data-role="reload"]').isVisible(), true);
  await context.close();
});
