// Adaptador local de la sincronización contra IndexedDB falso + motor real + GitHub falso (CC-020):
// lo que el motor lee y aplica de verdad, incluida la URL del gimnasio y la copia previa a la migración.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { createSyncEngine, KEYS } from '../js/sync/engine.js';
import { emptyDoc, isTombstone } from '../js/lib/merge.js';
import { NOW, TOKEN, fakeGithub, memoryStorage } from './helpers/sync-doubles.js';

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
const repo = await import('../js/db/repo.js');
const { createLocalAdapter } = await import('../js/sync/local.js');

const subject = (id, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', ...extra });
const event = (id, updatedAt, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2026-05-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt, ...extra,
});

function engineWithRealLocal(gh, clock = { t: Date.now() }) {
  const storage = memoryStorage();
  storage.setItem(KEYS.config, JSON.stringify({ owner: 'usuario', repo: 'dashboard-data' }));
  storage.setItem(KEYS.token, TOKEN);
  storage.setItem(KEYS.schema, '3');
  const local = createLocalAdapter();
  const engine = createSyncEngine({
    fetch: gh.fetch, storage, local, nowMs: () => clock.t, localStamp: () => '2026-11-29T10:00', isOnline: () => true,
    onApplied: () => store.afterRemoteApply(), onSynced: () => local.afterSync(),
  });
  return { engine, storage, local, clock };
}

beforeEach(async () => {
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('readDoc: documento completo con tombstones, versión del esquema y la URL del gimnasio con su sello', async () => {
  await store.saveSubject(subject('s1'));
  await store.saveEvent({ ...event('e1'), updatedAt: undefined });
  await store.deleteEvent('e1');
  store.setPref('gymUrl', 'https://example.com/gym/');
  const doc = await createLocalAdapter().readDoc();
  assert.equal(doc.app, 'dashboard-personal-sync');
  assert.equal(doc.schemaVersion, 4);
  assert.deepEqual(doc.subjects.map((s) => s.id), ['s1']);
  assert.equal(isTombstone(doc.events[0]), true);
  assert.equal(doc.prefs.gymUrl.value, 'https://example.com/gym/');
  assert.ok(doc.prefs.gymUrl.updatedAt > 0);
});

test('applyDoc: aplica registros nuevos y la URL del gimnasio más reciente, y avisa de que cambió algo', async () => {
  const local = createLocalAdapter();
  const doc = { ...(await local.readDoc()), events: [event('r1', NOW)], prefs: { gymUrl: { value: 'https://remoto.example/gym', updatedAt: NOW } } };
  assert.equal(await local.applyDoc(doc), true);
  assert.deepEqual((await repo.loadAllRaw()).events.map((e) => e.id), ['r1']);
  assert.equal(store.state.prefs.gymUrl, 'https://remoto.example/gym');
  assert.equal(await local.applyDoc(doc), false, 'aplicar lo mismo otra vez no cambia nada');
});

test('afterSync: borra la copia previa a la migración (y no falla si no existe)', async () => {
  const local = createLocalAdapter();
  await local.afterSync();
  assert.equal(await repo.readPreMigrationBackup(), null);
  const db = await (await import('../js/db/db.js')).openDB();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key: 'preMigrationBackup', createdAt: '2026-11-29T10:00' });
  await new Promise((resolve) => (tx.oncomplete = resolve));
  assert.ok(await repo.readPreMigrationBackup());
  await local.afterSync();
  assert.equal(await repo.readPreMigrationBackup(), null);
});

test('ciclo completo con IndexedDB real: sube lo local, baja lo remoto y el store lo refleja', async () => {
  const cloud = { ...emptyDoc(), events: [event('de-la-nube', NOW)] };
  const gh = fakeGithub({ doc: cloud });
  await store.saveEvent({ ...event('local'), updatedAt: undefined });
  const { engine } = engineWithRealLocal(gh);
  const result = await engine.syncNow('manual');
  assert.equal(result.ok, true);
  assert.deepEqual(store.state.events.map((e) => e.id).sort(), ['de-la-nube', 'local']);
  assert.deepEqual(JSON.parse(gh.file.text).events.map((e) => e.id).sort(), ['de-la-nube', 'local']);
});

test('un borrado remoto se aplica en local y el evento desaparece del store', async () => {
  await store.saveEvent({ ...event('e1'), updatedAt: undefined });
  const gh = fakeGithub({ doc: emptyDoc() });
  const { engine, clock } = engineWithRealLocal(gh);
  await engine.syncNow('manual');
  const uploaded = JSON.parse(gh.file.text);
  uploaded.events = uploaded.events.map((e) => ({ ...e, deletedAt: Date.now() + 5, updatedAt: Date.now() + 5 }));
  gh.file = { ...gh.file, text: JSON.stringify(uploaded), sha: 'sha-borrado', etag: '"borrado"' };
  clock.t = Date.now() + 10;
  await engine.syncNow('manual');
  assert.equal(store.state.events.length, 0);
});
