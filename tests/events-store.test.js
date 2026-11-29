// Eventos recurrentes / varios días integrados con el store, el día, el calendario y la urgencia.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { dayInfo } from '../js/lib/calendar.js';
import { alertInfo, classifyUrgency, sortRadar } from '../js/lib/urgency.js';
import { expandEvents } from '../js/lib/events.js';

const ev = (id, extra = {}) => ({
  id, title: `E ${id}`, categoryId: 'cat-exam', date: '2026-03-02', endDate: null, time: null, endTime: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const exc = (id, eventId, date, kind, extra = {}) => ({ id, eventId, date, kind, blockId: null, activityId: null, toDate: null, room: '', start: '', end: '', label: '', ...extra });

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
const { buildDay } = await import('../js/state/day.js');

beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

const at = (date, time = '08:00') => ({ date, time, minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) });
const weekly = { freq: 'weekly', every: 1, until: null };

test('borrar un evento recurrente borra sus excepciones y «Deshacer» devuelve todo', async () => {
  await store.saveEvent(ev('w', { repeat: weekly }));
  await store.saveException(exc('x1', 'w', '2026-03-09', 'cancel'));
  const undo = await store.deleteEvent('w');
  assert.deepEqual([store.state.events.length, store.state.exceptions.length], [0, 0]);
  await undo();
  assert.deepEqual([store.state.events.length, store.state.exceptions.length], [1, 1]);
});

test('«hecha» por ocurrencia: solo esa fecha; deshacer la quita; el evento base no cambia', async () => {
  await store.saveEvent(ev('w', { repeat: weekly }));
  const undo = await store.setEventStatus('w', 'done', '2026-03-09');
  assert.equal(store.state.events[0].status, 'pending');
  assert.deepEqual(store.state.exceptions.map((x) => [x.eventId, x.date, x.kind]), [['w', '2026-03-09', 'done']]);
  const list = expandEvents(store.state.events, store.state.exceptions, '2026-03-02', '2026-03-16');
  assert.deepEqual(list.map((i) => i.status), ['pending', 'done', 'pending']);
  await undo();
  assert.equal(store.state.exceptions.length, 0);
});

test('el día incluye ocurrencias recurrentes y los tramos de un evento de varios días', async () => {
  await store.saveEvent(ev('w', { repeat: weekly, time: '10:00' }));
  await store.saveEvent(ev('t', { date: '2026-03-10', endDate: '2026-03-12', title: 'Viaje' }));
  const ctx = store.context();
  const ids = (date) => buildDay(date, ctx, at(date)).items.filter((i) => i.kind === 'event').map((i) => `${i.ref.id}:${i.ref.span}`);
  assert.deepEqual(ids('2026-03-09'), ['w:single']);
  assert.deepEqual(ids('2026-03-10'), ['t:start']);
  assert.deepEqual(ids('2026-03-11'), ['t:middle']);
  assert.deepEqual(ids('2026-03-12'), ['t:end']);
  assert.deepEqual(ids('2026-03-13'), []);
});

test('calendario: marcador en CADA día de un evento de varios días y en cada ocurrencia', () => {
  const events = [ev('t', { date: '2026-03-10', endDate: '2026-03-12' }), ev('m', { date: '2026-01-31', repeat: { freq: 'monthly', every: 1, until: null } })];
  const marks = (date) => dayInfo(date, { events, exceptions: [] }).markers.length;
  assert.deepEqual(['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13'].map(marks), [0, 1, 1, 1, 0]);
  assert.equal(marks('2026-02-28'), 1);
  assert.equal(marks('2026-02-27'), 0);
  assert.equal(dayInfo('2026-03-11', { events }).count, 1);
});

test('urgencia de varios días: en curso no está vencido; vence al terminar', () => {
  const trip = ev('t', { date: '2026-03-10', endDate: '2026-03-12', time: '08:00', endTime: '20:00' });
  assert.equal(classifyUrgency(trip, at('2026-03-11')), 'today');
  assert.equal(classifyUrgency(trip, at('2026-03-12', '21:00')), 'overdue');
  assert.equal(classifyUrgency(trip, at('2026-03-09')), 'soon');
  const [row] = sortRadar([trip], at('2026-03-11'));
  assert.equal(row.text, 'En curso');
  assert.equal(alertInfo([trip], at('2026-03-11')).state, 'today');
});

test('un evento sin fecha no entra en el día, ni en el calendario ni en las alertas', async () => {
  await store.saveEvent(ev('i', { date: null }));
  const ctx = store.context();
  assert.deepEqual(buildDay('2026-03-02', ctx, at('2026-03-02')).items.filter((i) => i.kind === 'event'), []);
  assert.equal(dayInfo('2026-03-02', { events: ctx.events }).count, 0);
  assert.deepEqual(expandEvents(ctx.events, ctx.exceptions, '2026-01-01', '2030-01-01'), []);
});
