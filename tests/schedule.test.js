import test from 'node:test';
import assert from 'node:assert/strict';
import { filterByTerm, isActiveClass, resolveDay } from '../js/lib/schedule.js';

// 2026-11-30 es lunes (weekday 1).
const blocks = [
  { id: 'b1', subjectId: 's1', weekday: 1, start: '11:00', end: '13:00', room: 'A1', type: 'theory' },
  { id: 'b2', subjectId: 's2', weekday: 1, start: '08:30', end: '10:30', room: 'Lab 2', type: 'lab' },
  { id: 'b3', subjectId: 's1', weekday: 2, start: '09:00', end: '11:00', room: 'A1', type: 'practice' },
];

test('devuelve las clases del día ordenadas por hora', () => {
  const day = resolveDay('2026-11-30', { blocks, exceptions: [] });
  assert.equal(day.weekday, 1);
  assert.deepEqual(day.classes.map((c) => c.blockId), ['b2', 'b1']);
  assert.ok(day.classes.every((c) => c.state === 'normal'));
  assert.equal(day.holiday, null);
});

test('día sin clases', () => {
  assert.deepEqual(resolveDay('2026-11-29', { blocks, exceptions: [] }).classes, []);
});

test('cancelar una clase puntual no altera otras fechas', () => {
  const exceptions = [{ id: 'x1', date: '2026-11-30', kind: 'cancel', blockId: 'b1' }];
  const day = resolveDay('2026-11-30', { blocks, exceptions });
  assert.equal(day.classes.find((c) => c.blockId === 'b1').state, 'cancelled');
  assert.equal(day.classes.find((c) => c.blockId === 'b2').state, 'normal');
  const next = resolveDay('2026-12-07', { blocks, exceptions });
  assert.ok(next.classes.every((c) => c.state === 'normal'));
});

test('mover cambia aula/hora y conserva el original; reordena', () => {
  const exceptions = [{ id: 'x2', date: '2026-11-30', kind: 'move', blockId: 'b1', room: 'B3', start: '07:30', end: '09:30' }];
  const day = resolveDay('2026-11-30', { blocks, exceptions });
  const moved = day.classes.find((c) => c.blockId === 'b1');
  assert.equal(moved.state, 'moved');
  assert.equal(moved.room, 'B3');
  assert.equal(moved.start, '07:30');
  assert.deepEqual(moved.original, { start: '11:00', end: '13:00', room: 'A1' });
  assert.equal(day.classes[0].blockId, 'b1'); // ahora es la primera
  assert.ok(isActiveClass(moved));
});

test('mover solo el aula deja la hora original', () => {
  const exceptions = [{ id: 'x3', date: '2026-11-30', kind: 'move', blockId: 'b2', room: 'Lab 9', start: '', end: '' }];
  const moved = resolveDay('2026-11-30', { blocks, exceptions }).classes.find((c) => c.blockId === 'b2');
  assert.equal(moved.room, 'Lab 9');
  assert.equal(moved.start, '08:30');
});

test('festivo marca todo el día y gana a cancelar/mover', () => {
  const exceptions = [
    { id: 'h', date: '2026-11-30', kind: 'holiday', blockId: null, label: 'Fiesta local' },
    { id: 'x', date: '2026-11-30', kind: 'cancel', blockId: 'b1' },
  ];
  const day = resolveDay('2026-11-30', { blocks, exceptions });
  assert.equal(day.holiday.label, 'Fiesta local');
  assert.ok(day.classes.every((c) => c.state === 'holiday'));
  assert.ok(day.classes.every((c) => !isActiveClass(c)));
});

test('cancelar tiene prioridad sobre mover para el mismo bloque', () => {
  const exceptions = [
    { id: 'm', date: '2026-11-30', kind: 'move', blockId: 'b1', room: 'Z' },
    { id: 'c', date: '2026-11-30', kind: 'cancel', blockId: 'b1' },
  ];
  assert.equal(resolveDay('2026-11-30', { blocks, exceptions }).classes.find((c) => c.blockId === 'b1').state, 'cancelled');
});

test('filtrado por cuatrimestre', () => {
  const subjects = [{ id: 's1', term: 'Q1' }, { id: 's2', term: 'Q2' }];
  assert.deepEqual(filterByTerm(blocks, subjects, 'Q1').map((b) => b.id), ['b1', 'b3']);
  assert.deepEqual(filterByTerm(blocks, subjects, 'Q2').map((b) => b.id), ['b2']);
});
