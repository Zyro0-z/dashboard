// CC-021 / CC-045: archivo de histórico — lógica, almacenamiento y sincronización (contenido antes que data.json).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { createSyncEngine, KEYS } from '../js/sync/engine.js';
import { TOKEN, fakeGithub, memoryStorage } from './helpers/sync-doubles.js';
import { ARCHIVE_APP_ID, archivePath, courseOf, cutoffOptions, selectForArchive, validateArchiveBody } from '../js/lib/archive.js';
import { isTombstone } from '../js/lib/merge.js';

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
const repo = await import('../js/db/repo.js');
const { createLocalAdapter } = await import('../js/sync/local.js');

const subject = (id, term, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term, ...extra });
const block = (id, subjectId) => ({ id, subjectId, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
const event = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2026-05-01', endDate: null, time: null, endTime: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});

async function seed() {
  await store.saveSubject(subject('s1', 'Q1'));
  await store.saveSubject(subject('s2', 'Q2'));
  await store.saveBlock(block('b1', 's1'));
  await store.saveBlock(block('b2', 's2'));
  await store.saveEvent(event('e1', { subjectId: 's1' }));
  await store.saveEvent(event('e2', { subjectId: 's2' }));
  await store.saveEvent(event('e3', { date: '2025-01-10', status: 'done', title: 'Viejo' }));
  await repo.putMany('attendance', [{ key: 'b1@2026-03-02', blockId: 'b1', subjectId: 's1', date: '2026-03-02', attended: true }]);
  await store.init();
}

function engineFor(gh) {
  const storage = memoryStorage();
  storage.setItem(KEYS.config, JSON.stringify({ owner: 'usuario', repo: 'dashboard-data' }));
  storage.setItem(KEYS.token, TOKEN);
  storage.setItem(KEYS.schema, '4');
  const local = createLocalAdapter();
  const engine = createSyncEngine({
    fetch: gh.fetch, storage, local, nowMs: () => Date.now(), localStamp: () => '2026-11-29T10:00', isOnline: () => true,
    onApplied: () => store.afterRemoteApply(), onSynced: () => local.afterSync(),
  });
  return { engine, storage };
}

beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('selección: por cuatrimestre arrastra clases, eventos y asistencia; «antes de» solo toca lo ya hecho que no se calcula', async () => {
  await seed();
  const term = selectForArchive(store.state, { scope: 'term', term: 'Q1' });
  assert.deepEqual([term.subjects, term.blocks, term.events, term.attendance].map((l) => l.length), [1, 1, 1, 1]);
  const before = selectForArchive(store.state, { scope: 'before', before: '2026-01-01' });
  assert.deepEqual(before.events.map((e) => e.id), ['e3']);
  assert.equal(courseOf('2026-10-05'), '2026-27');
  assert.equal(courseOf('2027-03-01'), '2026-27');
  assert.deepEqual(cutoffOptions(store.state, '2026-11-29'), ['2026-01-01']);
});

test('archivar deja tombstones delgados, guarda el contenido y restaurar lo devuelve todo con sellos nuevos', async () => {
  await seed();
  const preview = store.previewArchive({ scope: 'term', term: 'Q1' });
  assert.deepEqual([preview.total, preview.fits], [4, true]);
  const { id, count } = await store.archiveSelection({ scope: 'term', term: 'Q1' });
  assert.equal(count, 4);
  assert.deepEqual([store.state.subjects.map((s) => s.id), store.state.blocks.map((b) => b.id), store.state.events.map((e) => e.id)], [['s2'], ['b2'], ['e2', 'e3']]);
  const raw = await repo.loadAllRaw();
  const slim = raw.subjects.find((s) => s.id === 's1');
  assert.deepEqual([isTombstone(slim), slim.archiveId, slim.name], [true, id, undefined], 'sin contenido en data.json');
  assert.equal(store.state.archives.length, 1);
  assert.deepEqual(validateArchiveBody((await repo.getArchiveBody(id)).body, id), []);
  assert.equal(await store.unarchive(id), 4);
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.events.length, store.state.archives.length], [2, 2, 3, 0]);
  assert.equal(await repo.getArchiveBody(id), null);
  // un archivo no aparece en la papelera y restaurar no deja nada colgando
  assert.equal((await store.loadTrash()).length, 0);
});

test('un archivo que no cabe o sin nada se rechaza; si un registro cambia mientras se archiva, no se toca nada', async () => {
  await seed();
  await assert.rejects(() => store.archiveSelection({ scope: 'term', term: 'Q3' }), /nada/i);
  const spec = { scope: 'term', term: 'Q1' };
  const body = selectForArchive(store.state, spec);
  const stale = { ...body, subjects: body.subjects.map((s) => ({ ...s, updatedAt: s.updatedAt - 1 })) };
  await assert.rejects(() => repo.archiveRecords({ archive: { id: 'ar-x', label: 'x', scope: 'term', term: 'Q1', before: null, createdAt: 1, counts: {}, bytes: 1 }, body: { ...stale } }), /cambiado/);
  assert.equal(store.state.subjects.length, 2);
  assert.equal((await repo.loadAllRaw()).archives.length, 0);
});

test('sync: el contenido se sube ANTES que data.json; otro dispositivo baja el contenido y ve lo archivado como borrado', async () => {
  await seed();
  const gh = fakeGithub();
  const { id } = await store.archiveSelection({ scope: 'term', term: 'Q1' });
  const a = engineFor(gh);
  const result = await a.engine.syncNow('manual');
  assert.equal(result.ok, true);
  const puts = gh.requests.filter((r) => r.init.method === 'PUT').map((r) => r.url.split('/contents/')[1]);
  assert.deepEqual(puts, [archivePath(id), 'data.json']);
  const remoteDoc = JSON.parse(gh.file.text);
  assert.equal(remoteDoc.archives.length, 1);
  assert.equal(remoteDoc.subjects.find((s) => s.id === 's1').name, undefined, 'data.json no lleva el contenido archivado');
  assert.equal(JSON.parse(gh.files.get(archivePath(id))).app, ARCHIVE_APP_ID);
  assert.equal((await repo.getArchiveBody(id)).uploaded, true);

  // Dispositivo B (vacío): baja el índice y el contenido.
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
  const b = engineFor(gh);
  assert.equal((await b.engine.syncNow('manual')).ok, true);
  assert.deepEqual(store.state.subjects.map((s) => s.id), ['s2']);
  assert.equal(store.state.archives.length, 1);
  const body = (await repo.getArchiveBody(id))?.body;
  assert.equal(body.subjects[0].id, 's1');
  assert.equal(await store.unarchive(id), 4, 'B puede restaurarlo');
});

test('si la subida del contenido falla, data.json NO se escribe y el archivo sigue pendiente (nada se pierde)', async () => {
  await seed();
  const gh = fakeGithub();
  const a = engineFor(gh);
  assert.equal((await a.engine.syncNow('manual')).ok, true); // estado previo en la nube
  const before = gh.file.text;
  const { id } = await store.archiveSelection({ scope: 'term', term: 'Q1' });
  gh.failArchivePut = true;
  const failed = await a.engine.syncNow('manual');
  assert.equal(failed.ok, false);
  assert.equal(gh.file.text, before);
  assert.equal((await repo.getArchiveBody(id)).uploaded, false);
  gh.failArchivePut = false;
  assert.equal((await a.engine.syncNow('manual')).ok, true);
  assert.equal(JSON.parse(gh.file.text).archives.length, 1);
});

test('contenido inválido o de una versión más nueva en la nube: no se guarda; reintento si falta', async () => {
  const gh = fakeGithub();
  await seed();
  const { id } = await store.archiveSelection({ scope: 'term', term: 'Q1' });
  const a = engineFor(gh);
  await a.engine.syncNow('manual');
  const good = gh.files.get(archivePath(id));
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
  gh.files.set(archivePath(id), JSON.stringify({ ...JSON.parse(good), schemaVersion: 99 }));
  const b = engineFor(gh);
  await b.engine.syncNow('manual');
  assert.equal(await repo.getArchiveBody(id), null);
  gh.files.set(archivePath(id), good);
  await b.engine.syncNow('manual');
  assert.ok(await repo.getArchiveBody(id));
});

test('prune: el contenido de un archivo que ya no está en el índice se retira de este dispositivo', async () => {
  await seed();
  const { id } = await store.archiveSelection({ scope: 'term', term: 'Q1' });
  await repo.markArchiveUploaded(id);
  await repo.pruneArchiveBodies();
  assert.ok(await repo.getArchiveBody(id), 'sigue vivo en el índice: se conserva');
  await store.removeArchive(id);
  assert.equal(await repo.getArchiveBody(id), null);
});
