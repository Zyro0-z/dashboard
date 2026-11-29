// CC-037 / CC-039 / CC-032 / CC-040: recurrencia, varios días, nocturnos y bandeja (lógica pura).
import test from 'node:test';
import assert from 'node:assert/strict';
import { baseOf, eventViewsOn, expandEvents, isOccurrenceStart, nextInstance, occurrenceStarts, radarInstances, undatedEvents, viewOn } from '../js/lib/events.js';
import { normalizeEvent, validateEvent } from '../js/lib/model.js';

const ev = (id, extra = {}) => ({
  id, title: `E ${id}`, categoryId: 'cat-exam', date: '2026-01-31', endDate: null, time: null, endTime: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const x = (id, eventId, date, kind, extra = {}) => ({ id, eventId, date, kind, blockId: null, activityId: null, toDate: null, room: '', start: '', end: '', label: '', ...extra });
const monthly = (extra = {}) => ev('m', { repeat: { freq: 'monthly', every: 1, until: null }, ...extra });

test('mensual: el 31 cae el último día de cada mes y vuelve al 31 (siempre desde la ancla)', () => {
  assert.deepEqual(occurrenceStarts(monthly(), '2026-01-01', '2026-05-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
});

test('anual: 29 de febrero → 28 en años no bisiestos y 29 en bisiestos', () => {
  const e = ev('y', { date: '2024-02-29', repeat: { freq: 'yearly', every: 1, until: null } });
  assert.deepEqual(occurrenceStarts(e, '2024-01-01', '2028-12-31'), ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
});

test('semanal cada 2 semanas y «cada N meses», con fin opcional (until incluido)', () => {
  const w = ev('w', { date: '2026-03-02', repeat: { freq: 'weekly', every: 2, until: '2026-04-13' } });
  assert.deepEqual(occurrenceStarts(w, '2026-01-01', '2026-12-31'), ['2026-03-02', '2026-03-16', '2026-03-30', '2026-04-13']);
  const q = ev('q', { date: '2026-01-15', repeat: { freq: 'monthly', every: 3, until: null } });
  assert.deepEqual(occurrenceStarts(q, '2026-01-01', '2026-12-31'), ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']);
});

test('una ventana lejana no recorre desde la ancla ni devuelve de más', () => {
  const w = ev('w', { date: '2020-01-06', repeat: { freq: 'weekly', every: 1, until: null } });
  const out = occurrenceStarts(w, '2030-06-01', '2030-06-30');
  assert.equal(out.length, 4);
  assert.ok(out.every((d) => d >= '2030-06-01' && d <= '2030-06-30'));
  assert.equal(isOccurrenceStart(w, '2030-06-03'), true);
  assert.equal(isOccurrenceStart(w, '2030-06-04'), false);
});

test('no se duplican: el evento se guarda una vez y las instancias nunca repiten fecha', () => {
  const list = expandEvents([monthly()], [], '2026-01-01', '2027-12-31');
  assert.equal(new Set(list.map((i) => i.date)).size, list.length);
  assert.equal(list.length, 24);
  assert.ok(list.every((i) => baseOf(i).id === 'm'));
});

test('excepciones por ocurrencia: saltar, mover (fecha/hora/lugar) y hecha', () => {
  const e = monthly({ time: '09:00', endTime: '10:00', place: 'ITV' });
  const exceptions = [
    x('x1', 'm', '2026-02-28', 'cancel'),
    x('x2', 'm', '2026-03-31', 'move', { toDate: '2026-04-02', start: '11:00', end: '12:00', room: 'Otra' }),
    x('x3', 'm', '2026-01-31', 'done'),
  ];
  const list = expandEvents([e], exceptions, '2026-01-01', '2026-05-31');
  assert.deepEqual(list.map((i) => i.date), ['2026-01-31', '2026-04-02', '2026-04-30', '2026-05-31']);
  const moved = list.find((i) => i.occurrence.moved);
  assert.deepEqual([moved.time, moved.endTime, moved.place, moved.occurrence.baseDate], ['11:00', '12:00', 'Otra', '2026-03-31']);
  assert.equal(list[0].status, 'done');
  assert.equal(list[1].status, 'pending');
  assert.equal(e.status, 'pending', 'no muta la base');
});

test('una ocurrencia movida fuera de la ventana de su origen sigue apareciendo en su destino', () => {
  const exceptions = [x('x2', 'm', '2026-03-31', 'move', { toDate: '2026-04-15' })];
  const inApril = expandEvents([monthly()], exceptions, '2026-04-10', '2026-04-20');
  assert.deepEqual(inApril.map((i) => i.date), ['2026-04-15']);
  assert.deepEqual(expandEvents([monthly()], exceptions, '2026-03-25', '2026-03-31'), []);
});

test('nextInstance salta lo hecho y lo cancelado; radarInstances: normales tal cual y solo la próxima de cada recurrente', () => {
  const e = ev('w', { date: '2026-03-02', repeat: { freq: 'weekly', every: 1, until: null } });
  const ex = [x('a', 'w', '2026-03-09', 'done'), x('b', 'w', '2026-03-16', 'cancel')];
  assert.equal(nextInstance(e, ex, '2026-03-09').date, '2026-03-23');
  const rows = radarInstances([e, ev('solo', { date: '2026-03-20' }), ev('sin', { date: null })], ex, '2026-03-09');
  assert.deepEqual(rows.map((r) => r.date).sort(), ['2026-03-20', '2026-03-23']);
  assert.equal(nextInstance(ev('f', { date: '2026-03-02', repeat: { freq: 'weekly', every: 1, until: '2026-03-02' } }), [], '2026-03-09'), null);
});

// ---------- Varios días y nocturnos ----------

test('varios días: un tramo en cada día con start/middle/end y numeración', () => {
  const trip = ev('t', { date: '2026-12-18', endDate: '2026-12-20', time: '07:10', endTime: '21:00' });
  const spans = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'].map((d) => eventViewsOn(d, [trip])[0]?.span ?? null);
  assert.deepEqual(spans, [null, 'start', 'middle', 'end', null]);
  const [start] = eventViewsOn('2026-12-18', [trip]);
  assert.deepEqual([start.time, start.endTime, start.spanIndex, start.spanTotal], ['07:10', null, 1, 3]);
  const [end] = eventViewsOn('2026-12-20', [trip]);
  assert.deepEqual([end.time, end.endTime], ['00:00', '21:00']);
  const [mid] = eventViewsOn('2026-12-19', [trip]);
  assert.deepEqual([mid.time, mid.endTime], [null, null]);
});

test('nocturno 22:00–01:00 (CC-032): válido con endDate al día siguiente; el segundo día va de 00:00 a 01:00', () => {
  const night = normalizeEvent(ev('n', { date: '2026-06-10', endDate: '2026-06-11', time: '22:00', endTime: '01:00' }));
  assert.deepEqual(validateEvent(night), []);
  assert.deepEqual(eventViewsOn('2026-06-10', [night]).map((v) => [v.span, v.time, v.endTime]), [['start', '22:00', null]]);
  assert.deepEqual(eventViewsOn('2026-06-11', [night]).map((v) => [v.span, v.time, v.endTime]), [['end', '00:00', '01:00']]);
});

test('validación: fin anterior al inicio sin endDate se rechaza; endDate anterior a la fecha, también; el mismo día exige fin posterior', () => {
  assert.ok(validateEvent(normalizeEvent(ev('a', { time: '22:00', endTime: '01:00', date: '2026-06-10' }))).some((m) => /posterior/.test(m)));
  assert.ok(validateEvent(normalizeEvent(ev('b', { date: '2026-06-10', endDate: '2026-06-09' }))).some((m) => /anterior/.test(m)));
  assert.ok(validateEvent(normalizeEvent(ev('c', { date: '2026-06-10', endDate: '2026-06-10', time: '10:00', endTime: '09:00' }))).some((m) => /posterior/.test(m)));
  assert.deepEqual(validateEvent(normalizeEvent(ev('d', { date: '2026-06-10', endDate: '2026-06-12' }))), []);
  assert.ok(validateEvent(normalizeEvent(ev('e', { date: '2026-06-10', endDate: '2028-06-12' }))).length > 0, 'duración máxima');
});

test('recurrente de varios días: cada ocurrencia ocupa su tramo y una que empezó antes sigue viva', () => {
  const e = ev('c', { date: '2026-03-01', endDate: '2026-03-03', repeat: { freq: 'monthly', every: 1, until: null } });
  assert.deepEqual(eventViewsOn('2026-04-02', [e]).map((v) => [v.span, v.date]), [['middle', '2026-04-01']]);
  assert.deepEqual(eventViewsOn('2026-04-04', [e]), []);
});

test('viewOn fuera del rango devuelve null', () => {
  assert.equal(viewOn(ev('a'), '2026-02-01'), null);
});

// ---------- Bandeja ----------

test('sin fecha (CC-040): válido, sin hora ni repetición, ordenado y fuera de los tramos por día', () => {
  const inbox = normalizeEvent(ev('i', { date: null, time: '10:00', repeat: { freq: 'weekly', every: 1, until: null } }));
  assert.equal(inbox.date, null);
  assert.deepEqual([inbox.time, inbox.repeat, inbox.endDate], [null, null, null]);
  assert.deepEqual(validateEvent(inbox), []);
  assert.ok(validateEvent({ ...inbox, time: '10:00' }).some((m) => /Sin fecha/.test(m)));
  assert.ok(validateEvent(normalizeEvent(ev('j', { date: '' }))).some((m) => /fecha/.test(m)), 'una fecha vacía NO se convierte en «sin fecha»');
  const list = undatedEvents([ev('b', { date: null, title: 'B' }), ev('a', { date: null, title: 'A', status: 'done' }), ev('c', { date: null, title: 'C' }), ev('d')]);
  assert.deepEqual(list.map((e) => e.id), ['b', 'c', 'a']);
  assert.deepEqual(eventViewsOn('2026-01-31', [ev('i2', { date: null })]), []);
  assert.deepEqual(expandEvents([ev('i2', { date: null })], [], '2000-01-01', '2100-01-01'), []);
});

test('validación de la repetición', () => {
  const bad = (repeat) => validateEvent(normalizeEvent(ev('r', { repeat })));
  assert.deepEqual(bad({ freq: 'monthly', every: 2, until: '2027-01-31' }), []);
  assert.ok(bad({ freq: 'daily', every: 1, until: null }).length);
  assert.ok(bad({ freq: 'weekly', every: 0, until: null }).length);
  assert.ok(bad({ freq: 'weekly', every: 100, until: null }).length);
  assert.ok(bad({ freq: 'weekly', every: 1, until: '2026-01-01' }).length, 'termina antes de empezar');
  assert.ok(bad({ freq: 'weekly', every: 1, until: 'mañana' }).length);
});
