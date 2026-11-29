import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayTimeline, findNext } from '../js/lib/timeline.js';
import { resolveDay } from '../js/lib/schedule.js';
import { gymForDate } from '../js/lib/gym.js';

const blocks = [
  { id: 'b1', subjectId: 's1', weekday: 1, start: '08:30', end: '10:30', room: 'A', type: 'theory' },
  { id: 'b2', subjectId: 's1', weekday: 1, start: '11:00', end: '13:00', room: 'B', type: 'lab' },
  { id: 'b3', subjectId: 's1', weekday: 1, start: '15:30', end: '17:30', room: 'C', type: 'practice' },
  { id: 'b4', subjectId: 's1', weekday: 2, start: '09:00', end: '10:00', room: 'D', type: 'theory' },
];
const routine = [{ weekday: 1, name: 'Empuje', time: '19:00', rest: false }];
const activities = [
  { id: 'a1', title: 'Prácticas de coche', categoryId: 'cat-driving', weekdays: [1, 4], start: '20:00', end: '21:00', room: 'Autoescuela' },
];
const events = [
  { id: 'm1', subjectId: 's1', categoryId: 'cat-delivery', date: '2026-11-30', time: null, endTime: null, status: 'pending' },
  { id: 'm2', subjectId: 's1', categoryId: 'cat-exam', date: '2026-11-30', time: '12:00', endTime: null, status: 'pending' },
  { id: 'm3', subjectId: 's1', categoryId: 'cat-work', date: '2026-11-30', time: '14:00', endTime: null, status: 'done' },
  { id: 'm4', subjectId: null, categoryId: 'cat-medical', date: '2026-11-30', time: '16:00', endTime: '16:45', status: 'pending' },
];

function day(date, now, exceptions = [], done = []) {
  const resolved = resolveDay(date, { blocks, activities, exceptions });
  return buildDayTimeline({
    date,
    now,
    classes: resolved.classes,
    activities: resolved.activities,
    gym: gymForDate(date, routine, done),
    events: events.filter((m) => m.date === date),
  });
}

const at = (time, date = '2026-11-30') => ({ date, time, minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) });

test('orden cronológico: eventos sin hora primero; clases, eventos, gym y actividades a su hora; marcador "ahora" intercalado', () => {
  const items = day('2026-11-30', at('11:30'));
  assert.deepEqual(
    items.map((i) => (i.kind === 'now' ? 'now' : i.id)),
    ['event:m1', 'class:b1', 'class:b2', 'now', 'event:m2', 'event:m3', 'class:b3', 'event:m4', 'gym:2026-11-30', 'activity:a1'],
  );
});

test('fases y estados respecto a la hora actual', () => {
  const items = day('2026-11-30', at('11:30'));
  const by = Object.fromEntries(items.filter((i) => i.kind !== 'now').map((i) => [i.id, i]));
  assert.equal(by['class:b1'].state, 'past');
  assert.equal(by['class:b2'].state, 'current');
  assert.equal(by['class:b3'].state, 'upcoming');
  assert.equal(by['event:m3'].state, 'done');
  assert.equal(by['event:m3'].phase, 'upcoming');
  assert.equal(by['gym:2026-11-30'].state, 'upcoming');
});

test('el marcador solo existe hoy y va al final si ya pasó todo', () => {
  assert.ok(!day('2026-11-30', at('09:00', '2026-11-29')).some((i) => i.kind === 'now'));
  const late = day('2026-11-30', at('23:00'));
  assert.equal(late.at(-1).kind, 'now');
  const early = day('2026-11-30', at('06:00'));
  assert.equal(early[1].kind, 'now'); // tras el evento sin hora
});

test('días pasados y futuros', () => {
  const pastItems = day('2026-11-30', at('09:00', '2026-12-05'));
  assert.ok(pastItems.every((i) => i.phase === 'past'));
  const future = day('2026-11-30', at('09:00', '2026-11-20'));
  assert.ok(future.every((i) => i.phase === 'upcoming'));
});

test('excepciones y gym completado alteran el estado', () => {
  const items = day('2026-11-30', at('09:00'), [
    { id: 'x', date: '2026-11-30', kind: 'cancel', blockId: 'b1' },
    { id: 'y', date: '2026-11-30', kind: 'move', blockId: 'b2', room: 'Z' },
  ], ['2026-11-30']);
  const by = Object.fromEntries(items.filter((i) => i.kind !== 'now').map((i) => [i.id, i]));
  assert.equal(by['class:b1'].state, 'cancelled');
  assert.equal(by['class:b1'].phase, 'current');
  assert.equal(by['class:b2'].state, 'moved');
  assert.equal(by['gym:2026-11-30'].state, 'done');
});

test('festivo: todas las clases quedan en estado holiday', () => {
  const items = day('2026-11-30', at('09:00'), [{ id: 'h', date: '2026-11-30', kind: 'holiday', blockId: null }]);
  assert.ok(items.filter((i) => i.kind === 'class').every((i) => i.state === 'holiday'));
});

test('siguiente actividad: en curso, próxima hoy y salto a otro día', () => {
  const getItems = (date, now, exceptions = []) => day(date, now, exceptions);

  const current = findNext({ now: at('09:00'), getItems: (d) => getItems(d, at('09:00')) });
  assert.equal(current.item.id, 'class:b1');
  assert.equal(current.current, true);
  assert.equal(current.minutes, 90);

  const upcoming = findNext({ now: at('10:45'), getItems: (d) => getItems(d, at('10:45')) });
  assert.equal(upcoming.item.id, 'class:b2');
  assert.equal(upcoming.current, false);
  assert.equal(upcoming.minutes, 15);

  // Tras el gym y la actividad de las 20:00, la siguiente es la clase del martes a las 09:00.
  const next = findNext({ now: at('21:30'), getItems: (d) => getItems(d, at('21:30')) });
  assert.equal(next.item.id, 'class:b4');
  assert.equal(next.date, '2026-12-01');
  assert.equal(next.minutes, 11.5 * 60); // 21:30 → 09:00 del día siguiente
});

test('siguiente actividad ignora canceladas y devuelve null sin nada en el horizonte', () => {
  const now = at('08:00');
  const getItems = (d) => day(d, now, [{ id: 'x', date: '2026-11-30', kind: 'cancel', blockId: 'b1' }]);
  assert.equal(findNext({ now, getItems }).item.id, 'class:b2');
  assert.equal(findNext({ now: at('08:00', '2026-12-03'), getItems: () => [], horizonDays: 3 }), null);
});

test('actividad recurrente: aparece solo sus días, con su estado y excepciones', () => {
  const tuesday = day('2026-12-01', at('08:00', '2026-12-01'));
  assert.ok(!tuesday.some((i) => i.kind === 'activity'), 'el martes no hay actividad');
  const thursday = day('2026-12-03', at('08:00', '2026-12-03'));
  assert.equal(thursday.find((i) => i.kind === 'activity').ref.title, 'Prácticas de coche');

  const cancelled = day('2026-11-30', at('09:00'), [{ id: 'x', date: '2026-11-30', kind: 'cancel', blockId: null, activityId: 'a1' }]);
  assert.equal(cancelled.find((i) => i.id === 'activity:a1').state, 'cancelled');

  const moved = day('2026-11-30', at('09:00'), [{ id: 'y', date: '2026-11-30', kind: 'move', blockId: null, activityId: 'a1', start: '19:00', end: '20:00', room: '' }]);
  const item = moved.find((i) => i.id === 'activity:a1');
  assert.equal(item.state, 'moved');
  assert.equal(item.ref.start, '19:00');
  assert.deepEqual(item.ref.original, { start: '20:00', end: '21:00', room: 'Autoescuela' });
});

test('evento con hora de fin está en curso entre ambas horas', () => {
  const during = day('2026-11-30', at('16:20')).find((i) => i.id === 'event:m4');
  assert.equal(during.phase, 'current');
  assert.equal(day('2026-11-30', at('16:50')).find((i) => i.id === 'event:m4').phase, 'past');
  assert.equal(day('2026-11-30', at('15:00')).find((i) => i.id === 'event:m4').phase, 'upcoming');
});

test('siguiente actividad incluye actividades recurrentes y eventos con hora de cualquier categoría', () => {
  const at1545 = at('15:45');
  assert.equal(findNext({ now: at1545, getItems: (d) => day(d, at1545) }).item.id, 'class:b3'); // en curso 15:30-17:30
  const at1745 = at('17:45');
  assert.equal(findNext({ now: at1745, getItems: (d) => day(d, at1745) }).item.id, 'gym:2026-11-30');
  const at2015 = at('20:15'); // el gym (19:00-20:00) ya terminó; la actividad (20:00-21:00) está en curso
  const running = findNext({ now: at2015, getItems: (d) => day(d, at2015) });
  assert.equal(running.item.id, 'activity:a1');
  assert.equal(running.current, true);
  const at1610 = at('16:10', '2026-11-30');
  // el evento médico de 16:00-16:45 está en curso, pero la clase 15:30-17:30 también: gana la primera por orden
  assert.ok(['class:b3', 'event:m4'].includes(findNext({ now: at1610, getItems: (d) => day(d, at1610) }).item.id));
});
