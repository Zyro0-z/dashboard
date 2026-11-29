// Capa IndexedDB sobre un IndexedDB falso en memoria: migraciones, reapertura de conexión (CC-001) y fallos.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';

const idb = installFakeIndexedDB();
const db = await import('../js/db/db.js');
const repo = await import('../js/db/repo.js');
const store = await import('../js/state/store.js');

const event = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2026-05-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});

beforeEach(async () => {
  idb.reset();
  await store.init();
});

test('apertura nueva: crea todos los stores y las categorías por defecto no se duplican', async () => {
  const conn = await db.openDB();
  for (const name of db.ALL_STORES) assert.ok(conn.objectStoreNames.contains(name), name);
  assert.equal(conn.objectStoreNames.contains('milestones'), false);
});

test('put y loadAll: ida y vuelta con sello updatedAt', async () => {
  await store.saveEvent(event('e1'));
  assert.equal(store.state.events.length, 1);
  assert.ok(Number.isFinite(store.state.events[0].updatedAt));
});

test('CC-001: tras perder la conexión (onclose) la siguiente escritura reabre y tiene éxito', async () => {
  await store.saveEvent(event('e1'));
  idb.forceClose();
  await store.saveEvent(event('e2'));
  assert.equal(idb.dump('dashboard', 'events').length, 2);
});

test('CC-001: tras versionchange (otra pestaña) se vuelve a abrir en la misma versión', async () => {
  await store.saveEvent(event('e1'));
  const conn = await db.openDB();
  conn.onversionchange({ newVersion: db.DB_VERSION }); // otra pestaña pide la misma versión (p. ej. deleteDatabase)
  assert.equal(conn.closed, true);
  await store.saveEvent(event('e2'));
  assert.equal(idb.dump('dashboard', 'events').length, 2);
});

test('CC-001: si la reapertura también falla, avisa y propaga el error', async () => {
  await store.saveEvent(event('e1'));
  const seen = [];
  const off = db.onDbUnavailable((error) => seen.push(error.name));
  idb.forceClose();
  idb.faults.open = () => new DOMException('no hay', 'UnknownError');
  await assert.rejects(() => store.saveEvent(event('e2')));
  assert.deepEqual(seen, ['UnknownError']);
  idb.faults.open = null;
  off();
  await store.saveEvent(event('e3')); // y se recupera sola cuando vuelve
  assert.equal(idb.dump('dashboard', 'events').length, 2);
});

test('CC-001: una base de datos de versión MÁS NUEVA (otra pestaña la subió) avisa ya en el primer intento', async () => {
  await store.saveEvent(event('e1'));
  const seen = [];
  const off = db.onDbUnavailable((error) => seen.push(error.name));
  idb.forceClose();
  idb.faults.open = () => new DOMException('versión menor', 'VersionError');
  await assert.rejects(() => store.saveEvent(event('e2')), { name: 'VersionError' });
  assert.deepEqual(seen, ['VersionError'], 'un aviso, sin reintento inútil');
  idb.faults.open = null;
  off();
});

test('CC-001: un error que no es de conexión (validación, cuota) no se reintenta', async () => {
  let calls = 0;
  idb.faults.put = () => {
    calls += 1;
    return new DOMException('lleno', 'QuotaExceededError');
  };
  await assert.rejects(() => store.saveEvent(event('e1')), { name: 'QuotaExceededError' });
  assert.equal(calls, 1);
  assert.equal(idb.dump('dashboard', 'events').length, 0, 'la transacción abortada no deja nada a medias');
});
