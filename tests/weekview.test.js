import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GRID, MIN_SPAN, assignLanes, buildWeek, gridRange, layoutDay, nowOffset, spanOf, stepWeek, weekDates, weekTitle, weekdayInitial } from '../js/lib/weekview.js';

const item = (startMin, endMin, extra = {}) => ({ kind: 'event', allDay: false, startMin, endMin, id: `i${startMin}-${endMin}`, ...extra });

test('weekDates: de lunes a domingo, también al cruzar mes y año', () => {
  assert.deepEqual(weekDates('2026-12-02'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(weekDates('2026-11-30')[0], '2026-11-30');
  assert.equal(weekDates('2026-12-06')[0], '2026-11-30');
  assert.deepEqual(weekDates('2027-01-01').slice(0, 1), ['2026-12-28']);
  assert.equal(stepWeek('2026-12-02', 1), '2026-12-09');
  assert.equal(stepWeek('2026-03-01', -1), '2026-02-22');
});

test('weekTitle: rango legible y año correcto al cruzar', () => {
  assert.equal(weekTitle('2026-12-02'), '30 nov – 6 dic 2026');
  assert.equal(weekTitle('2026-12-30'), '28 dic 2026 – 3 ene 2027');
  assert.equal(weekdayInitial('2026-12-02'), 'X');
});

test('spanOf: duración real, mínimo visible y sin pasar de medianoche', () => {
  assert.equal(spanOf(item(600, 690)), 90);
  assert.equal(spanOf(item(600, 600)), MIN_SPAN);
  assert.equal(spanOf(item(600, 610)), MIN_SPAN);
  assert.equal(spanOf(item(1430, 1439)), 10);
  assert.equal(spanOf(item(1380, 60)), MIN_SPAN, 'termina «antes» de empezar: se muestra un bloque mínimo');
});

test('gridRange: rejilla por defecto y ampliación a horas enteras', () => {
  const base = gridRange([]);
  assert.deepEqual([base.startMin, base.endMin, base.minutes], [DEFAULT_GRID.startHour * 60, DEFAULT_GRID.endHour * 60, 900]);
  assert.equal(base.hours.length, 15);
  assert.equal(base.hours[0], 7);
  const wide = gridRange([item(5 * 60 + 30, 6 * 60), item(22 * 60, 23 * 60 + 15)]);
  assert.equal(wide.startMin, 5 * 60);
  assert.equal(wide.endMin, 24 * 60);
  const night = gridRange([item(0, 30)]);
  assert.equal(night.startMin, 0);
});

test('assignLanes: sin solapes un carril; con solapes se reparten y el grupo comparte el nº de carriles', () => {
  assert.deepEqual(assignLanes([{ start: 0, span: 60 }, { start: 60, span: 60 }]), [{ lane: 0, lanes: 1 }, { lane: 0, lanes: 1 }]);
  const two = assignLanes([{ start: 0, span: 90 }, { start: 30, span: 60 }]);
  assert.deepEqual(two, [{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }]);
  // cadena A-B solapan, B-C solapan, A-C no: C reutiliza el carril de A y el grupo tiene 2
  const chain = assignLanes([{ start: 0, span: 60 }, { start: 30, span: 60 }, { start: 60, span: 60 }]);
  assert.deepEqual(chain, [{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }, { lane: 0, lanes: 2 }]);
  // grupos independientes no se afectan
  const split = assignLanes([{ start: 0, span: 60 }, { start: 10, span: 60 }, { start: 300, span: 30 }]);
  assert.deepEqual(split.map((x) => x.lanes), [2, 2, 1]);
  assert.deepEqual(assignLanes([]), []);
});

test('assignLanes respeta el orden de entrada aunque llegue desordenada', () => {
  const out = assignLanes([{ start: 30, span: 60 }, { start: 0, span: 90 }]);
  assert.deepEqual(out, [{ lane: 1, lanes: 2 }, { lane: 0, lanes: 2 }]);
});

test('layoutDay: separa «todo el día», ignora el marcador de ahora y posiciona respecto al inicio de la rejilla', () => {
  const grid = gridRange([]);
  const items = [
    { kind: 'now', time: '10:00', minutes: 600 },
    item(-1, -1, { allDay: true, startMin: -1, endMin: -1 }),
    item(9 * 60, 10 * 60 + 30),
    item(9 * 60 + 30, 11 * 60),
  ];
  const { allDay, blocks } = layoutDay(items, grid);
  assert.equal(allDay.length, 1);
  assert.equal(blocks.length, 2);
  assert.deepEqual([blocks[0].start, blocks[0].span, blocks[0].lane, blocks[0].lanes], [120, 90, 0, 2]);
  assert.deepEqual([blocks[1].start, blocks[1].span, blocks[1].lane, blocks[1].lanes], [150, 90, 1, 2]);
});

test('layoutDay: un bloque nunca se sale de la rejilla', () => {
  const grid = { startMin: 480, endMin: 600, minutes: 120 };
  const { blocks } = layoutDay([item(570, 700)], grid);
  assert.equal(blocks[0].start + blocks[0].span <= grid.minutes, true);
});

test('nowOffset: solo hoy y dentro de la rejilla', () => {
  const grid = gridRange([]);
  const now = { date: '2026-12-02', time: '10:15', minutes: 615 };
  assert.equal(nowOffset(now, '2026-12-02', grid), 615 - 420);
  assert.equal(nowOffset(now, '2026-12-03', grid), null);
  assert.equal(nowOffset({ ...now, minutes: 120 }, '2026-12-02', grid), null);
  assert.equal(nowOffset({ ...now, minutes: 23 * 60 }, '2026-12-02', grid), null);
});

test('buildWeek: siete días, rejilla compartida y recuento', () => {
  const now = { date: '2026-12-02', time: '10:15', minutes: 615 };
  const days = {
    '2026-12-01': { holiday: null, items: [item(8 * 60, 9 * 60)] },
    '2026-12-02': { holiday: { label: 'Festivo' }, items: [{ kind: 'now' }, item(6 * 60, 7 * 60), item(-1, -1, { allDay: true })] },
  };
  const week = buildWeek('2026-12-02', (d) => days[d] ?? { holiday: null, items: [] }, now);
  assert.equal(week.days.length, 7);
  assert.equal(week.grid.startMin, 6 * 60, 'la rejilla se amplía para el bloque de las 6:00');
  assert.equal(week.days[0].date, '2026-11-30');
  assert.equal(week.days[1].count, 1);
  assert.equal(week.days[2].count, 2);
  assert.equal(week.days[2].now, 615 - 360);
  assert.equal(week.days[1].now, null);
  assert.equal(week.days[2].holiday.label, 'Festivo');
});
