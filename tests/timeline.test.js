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
const milestones = [
  { id: 'm1', subjectId: 's1', type: 'delivery', date: '2026-11-30', time: null, status: 'pending' },
  { id: 'm2', subjectId: 's1', type: 'exam', date: '2026-11-30', time: '12:00', status: 'pending' },
  { id: 'm3', subjectId: 's1', type: 'work', date: '2026-11-30', time: '14:00', status: 'done' },
];

function day(date, now, exceptions = [], done = []) {
  const resolved = resolveDay(date, { blocks, exceptions });
  return buildDayTimeline({
    date,
    now,
    classes: resolved.classes,
    gym: gymForDate(date, routine, done),
    milestones: milestones.filter((m) => m.date === date),
  });
}

const at = (time, date = '2026-11-30') => ({ date, time, minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) });

test('orden cronológico: hitos sin hora primero, gym a su hora, marcador "ahora" intercalado', () => {
  const items = day('2026-11-30', at('11:30'));
  assert.deepEqual(
    items.map((i) => (i.kind === 'now' ? 'now' : i.id)),
    ['milestone:m1', 'class:b1', 'class:b2', 'now', 'milestone:m2', 'milestone:m3', 'class:b3', 'gym:2026-11-30'],
  );
});

test('fases y estados respecto a la hora actual', () => {
  const items = day('2026-11-30', at('11:30'));
  const by = Object.fromEntries(items.filter((i) => i.kind !== 'now').map((i) => [i.id, i]));
  assert.equal(by['class:b1'].state, 'past');
  assert.equal(by['class:b2'].state, 'current');
  assert.equal(by['class:b3'].state, 'upcoming');
  assert.equal(by['milestone:m3'].state, 'done');
  assert.equal(by['milestone:m3'].phase, 'upcoming');
  assert.equal(by['gym:2026-11-30'].state, 'upcoming');
});

test('el marcador solo existe hoy y va al final si ya pasó todo', () => {
  assert.ok(!day('2026-11-30', at('09:00', '2026-11-29')).some((i) => i.kind === 'now'));
  const late = day('2026-11-30', at('23:00'));
  assert.equal(late.at(-1).kind, 'now');
  const early = day('2026-11-30', at('06:00'));
  assert.equal(early[1].kind, 'now'); // tras el hito sin hora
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

  // Tras el gym, la siguiente es la clase del martes a las 09:00.
  const next = findNext({ now: at('20:00'), getItems: (d) => getItems(d, at('20:00')) });
  assert.equal(next.item.id, 'class:b4');
  assert.equal(next.date, '2026-12-01');
  assert.equal(next.minutes, 13 * 60); // 20:00 → 09:00 del día siguiente
});

test('siguiente actividad ignora canceladas y devuelve null sin nada en el horizonte', () => {
  const now = at('08:00');
  const getItems = (d) => day(d, now, [{ id: 'x', date: '2026-11-30', kind: 'cancel', blockId: 'b1' }]);
  assert.equal(findNext({ now, getItems }).item.id, 'class:b2');
  assert.equal(findNext({ now: at('08:00', '2026-12-03'), getItems: () => [], horizonDays: 3 }), null);
});
