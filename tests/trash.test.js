// CC-035: papelera restaurable sobre los tombstones (lógica pura y con IndexedDB falso).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { entrySnapshot, entryTitle, trashEntries } from '../js/lib/trash.js';
import { RETENTION_MS, tombstone } from '../js/lib/merge.js';

const NOW = 1_800_000_000_000;
const subject = (id, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', updatedAt: 1, ...extra });
const block = (id, subjectId, extra = {}) => ({ id, subjectId, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory', updatedAt: 1, ...extra });
const event = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2026-05-01', time: null, endTime: null, endDate: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt: 1, ...extra,
});

test('una cascada forma UNA entrada con sus dependientes; el hijo borrado aparte es otra entrada', () => {
  const at = NOW - 1000;
  const raw = {
    subjects: [tombstone(subject('s1'), at)],
    blocks: [tombstone(block('b1', 's1'), at), tombstone(block('b2', 's1'), at - 5 * 86_400_000)],
    events: [tombstone(event('e1', { subjectId: 's1' }), at), tombstone(event('e2'), NOW - 5000)],
    exceptions: [tombstone({ id: 'x1', date: '2026-05-01', kind: 'cancel', blockId: 'b1', activityId: null, eventId: null, toDate: null, room: '', start: '', end: '', label: '', updatedAt: 1 }, at)],
  };
  const entries = trashEntries(raw, NOW);
  assert.deepEqual(entries.map((e) => e.id), ['subjects:s1', 'events:e2']);
  const cascade = entries.find((e) => e.id === 'subjects:s1');
  assert.deepEqual(cascade.members.map((c) => `${c.store}:${c.record.id}`).sort(), ['blocks:b1', 'events:e1', 'exceptions:x1']);
  // b2 se borró días antes que su asignatura: queda oculta hasta restaurar el padre.
  assert.equal(entries.some((e) => e.id === 'blocks:b2'), false);
  const snapshot = entrySnapshot(cascade);
  assert.deepEqual(Object.keys(snapshot).sort(), ['blocks', 'events', 'exceptions', 'subjects']);
});

test('no se listan: delgados (vaciados/archivados), reemplazos masivos, caducados ni gimnasio', () => {
  const raw = {
    events: [
      { ...tombstone(event('a'), NOW - 10), purged: true },
      { ...tombstone(event('b'), NOW - 10), archiveId: 'ar1' },
      { ...tombstone(event('c'), NOW - 10), bulk: true },
      tombstone(event('d'), NOW - RETENTION_MS - 1),
      tombstone(event('ok'), NOW - 10),
    ],
    gymLog: [tombstone({ date: '2026-05-01', done: true, updatedAt: 1 }, NOW - 10)],
  };
  assert.deepEqual(trashEntries(raw, NOW).map((e) => e.id), ['events:ok']);
});

test('un hijo cuyo padre no existe no se puede restaurar (la sync lo borraría de nuevo)', () => {
  assert.deepEqual(trashEntries({ blocks: [tombstone(block('b1', 'fantasma'), NOW - 10)] }, NOW), []);
});

test('títulos legibles', () => {
  const [entry] = trashEntries({ blocks: [tombstone(block('b1', 's1'), NOW - 10)], subjects: [subject('s1')] }, NOW);
  assert.equal(entryTitle(entry, { subjectName: () => 'CAL' }), 'CAL 09:00');
});

test('la fixture v3 real: los borrados existentes aparecen en la papelera', () => {
  const state = JSON.parse(readFileSync(new URL('./fixtures/v3-state.json', import.meta.url), 'utf8'));
  const dead = Object.values(state).flat().filter((r) => typeof r.deletedAt === 'number');
  const entries = trashEntries(state, Math.max(...dead.map((r) => r.deletedAt)) + 1000);
  assert.ok(entries.some((e) => e.store === 'events' && e.key === 'e-borrado'));
  assert.ok(entries.some((e) => e.store === 'activities' && e.key === 'seed-a2'));
});

// ---------- Con IndexedDB ----------

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
const repo = await import('../js/db/repo.js');

beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('borrar una asignatura → papelera → restaurar devuelve todo; «Deshacer» de la restauración lo vuelve a borrar', async () => {
  await store.saveSubject(subject('s1'));
  await store.saveBlock(block('b1', 's1'));
  await store.saveEvent(event('e1', { subjectId: 's1' }));
  await store.deleteSubject('s1');
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.events.length], [0, 0, 0]);

  const [entry] = await store.loadTrash();
  assert.equal(entry.id, 'subjects:s1');
  const undo = await store.restoreFromTrash(entry);
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.events.length], [1, 1, 1]);
  assert.equal((await store.loadTrash()).length, 0, 'ya no está en la papelera');

  await undo();
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.events.length], [0, 0, 0]);
  assert.equal((await store.loadTrash()).length, 1);
});

test('lo restaurado lleva un sello MAYOR que el del tombstone (se propaga a la nube)', async () => {
  await store.saveEvent(event('e1'));
  await store.deleteEvent('e1');
  const dead = (await repo.loadAllRaw()).events[0];
  const [entry] = await store.loadTrash();
  await store.restoreFromTrash(entry);
  const back = (await repo.loadAllRaw()).events[0];
  assert.ok(back.updatedAt > dead.updatedAt);
  assert.equal(back.deletedAt, undefined);
});

test('el «Deshacer» de la ronda 1 y la papelera conviven: tras deshacer, la papelera queda vacía', async () => {
  await store.saveEvent(event('e1'));
  const undo = await store.deleteEvent('e1');
  assert.equal((await store.loadTrash()).length, 1);
  await undo();
  assert.equal((await store.loadTrash()).length, 0);
  assert.equal(store.state.events.length, 1);
});

test('vaciar la papelera deja tombstones delgados: no se restaura pero el borrado sigue propagándose', async () => {
  await store.saveEvent(event('e1', { title: 'secreto' }));
  await store.deleteEvent('e1');
  assert.equal(await store.emptyTrash(), 1);
  assert.equal((await store.loadTrash()).length, 0);
  const [record] = (await repo.loadAllRaw()).events;
  assert.equal(typeof record.deletedAt, 'number');
  assert.equal(record.purged, true);
  assert.equal(record.title, undefined, 'sin contenido');
});

test('importar/vaciar datos (reemplazo masivo) no llena la papelera', async () => {
  await store.saveEvent(event('e1'));
  await store.clearData();
  assert.equal((await store.loadTrash()).length, 0);
  assert.equal(typeof (await repo.loadAllRaw()).events[0].deletedAt, 'number');
});
