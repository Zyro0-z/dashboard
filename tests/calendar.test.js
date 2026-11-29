import test from 'node:test';
import assert from 'node:assert/strict';
import { dayInfo, densityOf, monthGrid } from '../js/lib/calendar.js';
import { gymForDate } from '../js/lib/gym.js';

test('rejilla mensual lunes→domingo con 4, 5 o 6 semanas', () => {
  // Febrero 2027 empieza en lunes y tiene 28 días: 4 semanas exactas.
  const feb = monthGrid('2027-02-10');
  assert.equal(feb.length, 4);
  assert.equal(feb[0][0].date, '2027-02-01');
  assert.ok(feb.flat().every((c) => c.inMonth));

  // Noviembre 2026: empieza en domingo (6 + 30 días = 36 celdas) → 6 semanas; primera celda lunes 26 oct.
  const nov = monthGrid('2026-11-29');
  assert.equal(nov.length, 6);
  assert.equal(nov[0][0].date, '2026-10-26');
  assert.equal(nov[0][0].inMonth, false);
  assert.equal(nov[0][6].date, '2026-11-01');
  assert.equal(nov[0][6].inMonth, true);
  assert.ok(nov.every((w) => w.length === 7));

  // Mayo 2026: empieza en viernes (4 + 31 = 35 celdas) → 5 semanas.
  assert.equal(monthGrid('2026-05-15').length, 5);
});

test('densidad: 0, 1, 2–3, 4+', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(densityOf), [0, 1, 2, 2, 3, 3]);
});

const ctx = {
  blocks: [
    { id: 'b1', subjectId: 's1', weekday: 1, start: '09:00', end: '11:00', room: '', type: 'theory' },
    { id: 'b2', subjectId: 's1', weekday: 1, start: '12:00', end: '14:00', room: '', type: 'lab' },
  ],
  activities: [],
  exceptions: [],
  categories: [
    { id: 'cat-exam', name: 'Examen', order: 1 },
    { id: 'cat-delivery', name: 'Entrega', order: 2 },
    { id: 'cat-medical', name: 'Cita médica', order: 5 },
  ],
  events: [
    { id: 'm1', subjectId: 's1', categoryId: 'cat-exam', date: '2026-11-30', time: null, status: 'pending' },
    { id: 'm2', subjectId: 's1', categoryId: 'cat-exam', date: '2026-11-30', time: '10:00', status: 'pending' },
    { id: 'm3', subjectId: 's1', categoryId: 'cat-delivery', date: '2026-11-30', time: null, status: 'pending' },
  ],
  gymRoutine: [{ weekday: 1, name: 'Empuje', time: '19:00', rest: false }],
  gymDone: new Set(),
};

test('un marcador por tipo y uno por categoría de evento; densidad por número de elementos', () => {
  const info = dayInfo('2026-11-30', ctx); // lunes: 2 clases + gym + 3 eventos = 6
  assert.equal(info.count, 6);
  assert.equal(info.density, 3);
  assert.deepEqual(info.markers, [
    { kind: 'class', cat: null },
    { kind: 'gym', cat: null },
    { kind: 'event', cat: 'cat-exam' },
    { kind: 'event', cat: 'cat-delivery' },
  ]);
});

test('actividades recurrentes cuentan y tienen marcador propio; canceladas no', () => {
  const withActivity = { ...ctx, activities: [{ id: 'a1', title: 'Coche', categoryId: 'cat-medical', weekdays: [1], start: '20:00', end: '21:00', room: '' }] };
  const info = dayInfo('2026-11-30', withActivity);
  assert.equal(info.count, 7);
  assert.deepEqual(info.markers.map((m) => m.kind), ['class', 'activity', 'gym', 'event', 'event']);
  assert.equal(info.markers[1].cat, 'cat-medical');
  const cancelled = dayInfo('2026-11-30', { ...withActivity, exceptions: [{ id: 'x', date: '2026-11-30', kind: 'cancel', blockId: null, activityId: 'a1' }] });
  assert.equal(cancelled.count, 6);
  assert.ok(!cancelled.markers.some((m) => m.kind === 'activity'));
});

test('eventos sin asignatura (cita médica) también marcan el día; los marcadores tienen tope', () => {
  const only = dayInfo('2026-12-02', { ...ctx, events: [{ id: 'c', subjectId: null, categoryId: 'cat-medical', date: '2026-12-02', time: '09:00', status: 'pending' }] });
  assert.deepEqual(only.markers, [{ kind: 'event', cat: 'cat-medical' }]);
  const many = dayInfo('2026-12-02', {
    ...ctx,
    categories: Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, order: i })),
    events: Array.from({ length: 9 }, (_, i) => ({ id: `e${i}`, subjectId: null, categoryId: `c${i}`, date: '2026-12-02', time: null, status: 'pending' })),
  });
  assert.equal(many.markers.length, 5);
});

test('día vacío y día con un elemento', () => {
  assert.deepEqual(dayInfo('2026-12-02', ctx), { count: 0, density: 0, markers: [], holiday: false, period: false });
  const one = dayInfo('2026-12-03', { ...ctx, gymRoutine: [{ weekday: 4, name: 'X', time: '19:00', rest: false }] });
  assert.equal(one.density, 1);
  assert.deepEqual(one.markers, [{ kind: 'gym', cat: null }]);
});

test('clases canceladas o en festivo no cuentan; el festivo se indica', () => {
  const cancelOne = dayInfo('2026-11-30', { ...ctx, exceptions: [{ id: 'x', date: '2026-11-30', kind: 'cancel', blockId: 'b1' }] });
  assert.equal(cancelOne.count, 5);
  const holiday = dayInfo('2026-11-30', { ...ctx, exceptions: [{ id: 'h', date: '2026-11-30', kind: 'holiday', blockId: null }] });
  assert.ok(!holiday.markers.some((m) => m.kind === 'class'));
  assert.equal(holiday.holiday, true);
});

test('gym: descanso o sin rutina no aparece; completado se refleja', () => {
  const routine = [
    { weekday: 1, name: 'Empuje', time: '19:00', rest: false },
    { weekday: 3, name: 'Descanso', time: '18:00', rest: true },
  ];
  assert.equal(gymForDate('2026-12-02', routine, []), null); // miércoles descanso
  assert.equal(gymForDate('2026-12-03', routine, []), null); // jueves sin configurar
  assert.equal(gymForDate('2026-11-30', routine, ['2026-11-30']).done, true);
  assert.equal(gymForDate('2026-11-30', routine, []).done, false);
});
