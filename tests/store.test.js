// Acciones del store sobre IndexedDB falso: borrado con deshacer (CC-018), cascadas y sellos para la sincronización.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { isTombstone } from '../js/lib/merge.js';

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');

const subject = (id, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', ...extra });
const block = (id, subjectId) => ({ id, subjectId, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
const exception = (id, blockId) => ({ id, date: '2026-05-04', kind: 'cancel', blockId, activityId: null, room: '', start: '', end: '', label: '' });
const event = (id, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-exam', date: '2026-05-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const raw = (name) => idb.dump('dashboard', name);
const stampOf = (name, id) => raw(name).find((r) => r.id === id).updatedAt;

beforeEach(async () => {
  idb.reset();
  await store.init();
});

test('CC-018: borrar un evento y deshacer lo deja vivo y con sello mayor que el tombstone', async () => {
  await store.saveEvent(event('e1'));
  const undo = await store.deleteEvent('e1');
  assert.equal(store.state.events.length, 0);
  assert.ok(isTombstone(raw('events')[0]));
  const tombstoneStamp = stampOf('events', 'e1');
  await undo();
  assert.equal(store.state.events.length, 1);
  assert.equal(isTombstone(raw('events')[0]), false);
  assert.ok(stampOf('events', 'e1') > tombstoneStamp, 'el sello avanza para que se sincronice');
});

test('CC-018: borrar una asignatura con clases, excepciones y eventos y deshacer lo restaura TODO', async () => {
  await store.saveSubject(subject('s1'));
  await store.saveBlock(block('b1', 's1'));
  await store.saveException(exception('x1', 'b1'));
  await store.saveEvent(event('e1', { subjectId: 's1' }));
  await store.saveEvent(event('e2')); // no depende: no se toca
  const undo = await store.deleteSubject('s1');
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.exceptions.length, store.state.events.length], [0, 0, 0, 1]);
  await undo();
  assert.deepEqual([store.state.subjects.length, store.state.blocks.length, store.state.exceptions.length, store.state.events.length], [1, 1, 1, 2]);
});

test('CC-018: deshacer el borrado de una clase y de una actividad devuelve también sus excepciones', async () => {
  await store.saveSubject(subject('s1'));
  await store.saveBlock(block('b1', 's1'));
  await store.saveException(exception('x1', 'b1'));
  await (await store.deleteBlock('b1'))();
  assert.deepEqual([store.state.blocks.length, store.state.exceptions.length], [1, 1]);

  const category = store.state.categories[0].id;
  await store.saveActivity({ id: 'a1', title: 'Judo', categoryId: category, weekdays: [2], start: '18:00', end: '19:00', room: '' });
  await store.saveException({ ...exception('x2', null), activityId: 'a1' });
  await (await store.deleteActivity('a1'))();
  assert.deepEqual([store.state.activities.length, store.state.exceptions.length], [1, 2]);
});

test('CC-018: borrar una categoría reasignando y deshacer devuelve la categoría y la asignación original', async () => {
  const [from, to] = store.state.categories;
  await store.saveEvent(event('e1', { categoryId: from.id }));
  const undo = await store.deleteCategory(from.id, to.id);
  assert.equal(store.state.events[0].categoryId, to.id);
  await undo();
  assert.equal(store.state.events[0].categoryId, from.id);
  assert.ok(store.state.categories.some((c) => c.id === from.id));
});

test('CC-018: deshacer no pisa un registro que ya está vivo de nuevo', async () => {
  await store.saveEvent(event('e1'));
  const undo = await store.deleteEvent('e1');
  await store.saveEvent(event('e1', { title: 'Recreado' }));
  await undo();
  assert.equal(store.state.events[0].title, 'Recreado');
});

test('CC-018: cambiar el estado se puede deshacer y el sello avanza en ambos sentidos', async () => {
  await store.saveEvent(event('e1'));
  const before = stampOf('events', 'e1');
  const undo = await store.setEventStatus('e1', 'done');
  assert.equal(store.state.events[0].status, 'done');
  const middle = stampOf('events', 'e1');
  assert.ok(middle > before);
  await undo();
  assert.equal(store.state.events[0].status, 'pending');
  assert.ok(stampOf('events', 'e1') > middle);
});

test('CC-018: deshacer el estado conserva una edición hecha entre medias', async () => {
  await store.saveEvent(event('e1'));
  const undo = await store.setEventStatus('e1', 'done');
  await store.saveEvent({ ...store.state.events[0], title: 'Renombrado' });
  await undo();
  assert.deepEqual([store.state.events[0].status, store.state.events[0].title], ['pending', 'Renombrado']);
});
