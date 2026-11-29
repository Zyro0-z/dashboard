// Medianoche y fin de año (CC-020): aritmética de fechas/horas, urgencia y exportación .ics en el cambio de día.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, realMinutesBetween } from '../js/lib/dates.js';
import { buildICS } from '../js/lib/ics.js';
import { validateEvent } from '../js/lib/model.js';
import { classifyUrgency, minutesUntil } from '../js/lib/urgency.js';
import { resolveDay } from '../js/lib/schedule.js';

const event = (extra = {}) => ({
  id: 'e1', title: 't', categoryId: 'cat-other', date: '2026-11-30', time: '00:00', endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const lines = (events, pattern) => buildICS(events, {}, { stamp: '20261129T000000Z' }).split('\r\n').filter((l) => pattern.test(l));

test('addMinutes cruza medianoche, fin de mes y fin de año en los dos sentidos', () => {
  assert.deepEqual(addMinutes('2026-11-29', '23:30', 60), { date: '2026-11-30', time: '00:30' });
  assert.deepEqual(addMinutes('2026-12-31', '23:59', 2), { date: '2027-01-01', time: '00:01' });
  assert.deepEqual(addMinutes('2026-03-01', '00:10', -20), { date: '2026-02-28', time: '23:50' });
  assert.deepEqual(addMinutes('2028-02-28', '23:59', 1), { date: '2028-02-29', time: '00:00' });
});

test('realMinutesBetween: 23:59 → 00:01 son 2 minutos y al revés −2', () => {
  assert.equal(realMinutesBetween('2026-11-29', '23:59', '2026-11-30', '00:01'), 2);
  assert.equal(realMinutesBetween('2026-11-30', '00:01', '2026-11-29', '23:59'), -2);
});

test('urgencia justo antes, en y después de las 00:00 de un evento de medianoche', () => {
  const e = event();
  assert.equal(minutesUntil(e, { date: '2026-11-29', time: '23:59' }), 1);
  assert.equal(classifyUrgency(e, { date: '2026-11-29', time: '23:59' }), 'soon');
  assert.equal(classifyUrgency(e, { date: '2026-11-30', time: '00:00' }), 'today');
  assert.equal(classifyUrgency(e, { date: '2026-11-30', time: '00:01' }), 'overdue');
});

test('un evento sin hora vence a las 23:59 de su fecha, no a las 00:00', () => {
  const e = event({ time: null });
  assert.equal(classifyUrgency(e, { date: '2026-11-30', time: '23:58' }), 'today');
  assert.equal(classifyUrgency(e, { date: '2026-12-01', time: '00:00' }), 'overdue');
});

test('.ics: un evento a las 23:30 sin fin dura 1 h y termina al día siguiente', () => {
  assert.deepEqual(lines([event({ date: '2026-12-31', time: '23:30' })], /^DT(START|END)/), ['DTSTART:20261231T233000', 'DTEND:20270101T003000']);
});

test('el formulario no admite un fin anterior al inicio (los eventos no cruzan la medianoche, CC-032 fuera de alcance)', () => {
  assert.notEqual(validateEvent(event({ time: '23:30', endTime: '00:30' })).length, 0);
});

test('el horario de un día no se «desborda» al siguiente: una clase de lunes no aparece el martes', () => {
  const block = { id: 'b1', subjectId: 's1', weekday: 1, start: '22:00', end: '23:59', room: '', type: 'theory' };
  const monday = resolveDay('2026-11-30', { blocks: [block], exceptions: [] });
  const tuesday = resolveDay('2026-12-01', { blocks: [block], exceptions: [] });
  assert.equal(JSON.stringify(monday).includes('b1'), true);
  assert.equal(JSON.stringify(tuesday).includes('b1'), false);
});
