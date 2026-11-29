// CC-046: estadísticas de datos (asistencia y evolución de notas).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { attendanceReport, attendanceTotals, gradeEvolution, gradeEvolutionBySubject, nextAttendance } from '../js/lib/stats.js';
import { attendanceKey, validateAttendance } from '../js/lib/model.js';

const subjects = [{ id: 's1' }, { id: 's2' }];
const blocks = [
  { id: 'b1', subjectId: 's1', weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' },
  { id: 'b2', subjectId: 's1', weekday: 3, start: '09:00', end: '10:00', room: '', type: 'theory' },
  { id: 'b3', subjectId: 's2', weekday: 1, start: '11:00', end: '12:00', room: '', type: 'lab' },
];
const mark = (blockId, date, attended, subjectId = 's1') => ({ key: attendanceKey(blockId, date), blockId, subjectId, date, attended });

// Lunes 2, miércoles 4, lunes 9 y miércoles 11 de marzo de 2026.
test('informe: dadas, asistidas, faltas y sin marcar; las canceladas y festivos no cuentan; el futuro tampoco', () => {
  const exceptions = [
    { id: 'x1', kind: 'cancel', date: '2026-03-04', blockId: 'b2' },
    { id: 'x2', kind: 'holiday', date: '2026-03-09' },
  ];
  const attendance = [mark('b1', '2026-03-02', true), mark('b3', '2026-03-02', false, 's2'), { ...mark('b2', '2026-03-11', true), deletedAt: 5 }];
  const report = attendanceReport({ subjects, blocks, exceptions, attendance, from: '2026-03-01', to: '2026-03-31', today: '2026-03-11' });
  const by = Object.fromEntries(report.map((r) => [r.subjectId, r]));
  assert.deepEqual([by.s1.held, by.s1.attended, by.s1.absent, by.s1.unmarked, by.s1.rate], [2, 1, 0, 1, 1]);
  assert.deepEqual([by.s2.held, by.s2.attended, by.s2.absent, by.s2.rate], [1, 0, 1, 0]);
  // «hoy» recorta el rango: el 11 de marzo cuenta, lo posterior no.
  assert.equal(attendanceReport({ subjects, blocks, attendance, from: '2026-03-01', to: '2026-03-31', today: '2026-03-03' }).find((r) => r.subjectId === 's1').held, 1);
  assert.deepEqual(attendanceReport({ subjects, blocks, attendance, from: '2026-04-01', to: '2026-03-01', today: '2026-03-11' }).map((r) => r.held), [0, 0]);
});

test('una clase movida cuenta en su día; sin marcas la tasa es null', () => {
  const exceptions = [{ id: 'x', kind: 'move', date: '2026-03-02', blockId: 'b1', room: 'A2', start: '', end: '' }];
  const r = attendanceReport({ subjects, blocks, exceptions, attendance: [], from: '2026-03-02', to: '2026-03-02', today: '2026-03-02' });
  assert.deepEqual([r[0].held, r[0].rate], [1, null]);
});

test('totales de las marcas guardadas y ciclo del botón', () => {
  const t = attendanceTotals([mark('b1', '2026-03-02', true), mark('b1', '2026-03-09', false), { ...mark('b1', '2026-03-16', true), deletedAt: 3 }]);
  assert.deepEqual([t[0].attended, t[0].absent, t[0].rate], [1, 1, 0.5]);
  assert.deepEqual([undefined, true, false].map(nextAttendance), [true, false, null]);
  assert.deepEqual(validateAttendance(mark('b1', '2026-03-02', true)), []);
  assert.ok(validateAttendance({ ...mark('b1', '2026-03-02', true), key: 'otra' }).length);
});

test('evolución de notas: orden por fecha, acumulada y media ponderada; sin peso usa la media simple', () => {
  const ev = (id, date, grade, weight) => ({ id, title: id, date, grade, weight, subjectId: 's1' });
  const points = gradeEvolution([ev('c', '2026-06-01', 10, 40), ev('a', '2026-03-01', 4, 20), ev('b', '2026-04-01', 6, 40), ev('sin', '2026-05-01', null, 10), ev('f', null, 9, 10)]);
  assert.deepEqual(points.map((p) => p.eventId), ['a', 'b', 'c']);
  assert.deepEqual(points.map((p) => Math.round(p.accumulated * 100) / 100), [0.8, 3.2, 7.2]);
  assert.deepEqual(points.map((p) => Math.round(p.average * 100) / 100), [4, 5.33, 7.2]);
  const flat = gradeEvolution([ev('a', '2026-03-01', 4, 0), ev('b', '2026-04-01', 8, 0)]);
  assert.deepEqual(flat.map((p) => p.average), [4, 6]);
  const by = gradeEvolutionBySubject([ev('a', '2026-03-01', 4, 20), { id: 'z', date: '2026-03-01', grade: 5, weight: 10, subjectId: 's9' }], [{ id: 's1' }, { id: 's2' }]);
  assert.deepEqual(by.map((s) => [s.subjectId, s.points.length]), [['s1', 1]]);
});

// ---------- store ----------
const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('marcar asistencia: asistí → falté → sin marcar; una marca por clase y día, y se guarda con sello', async () => {
  await store.saveSubject({ id: 's1', name: 'A', code: 'A', color: 1, teacher: '', notes: '', term: 'Q1' });
  await store.saveBlock(blocks[0]);
  await store.setAttendance({ blockId: 'b1', subjectId: 's1', date: '2026-03-02' }, true);
  assert.deepEqual(store.state.attendance.map((a) => [a.key, a.attended]), [['b1@2026-03-02', true]]);
  await store.setAttendance({ blockId: 'b1', subjectId: 's1', date: '2026-03-02' }, false);
  assert.equal(store.state.attendance.length, 1);
  assert.equal(store.state.attendance[0].attended, false);
  await store.setAttendance({ blockId: 'b1', subjectId: 's1', date: '2026-03-02' }, null);
  assert.equal(store.state.attendance.length, 0);
  await store.setAttendance({ blockId: 'b1', subjectId: 's1', date: '2026-03-02' }, true);
  assert.equal(store.state.attendance.length, 1, 'se puede volver a marcar tras quitarla');
  await store.deleteBlock('b1');
  assert.equal(store.state.attendance.length, 0, 'borrar la clase borra su asistencia');
});
