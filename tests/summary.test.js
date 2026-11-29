import test from 'node:test';
import assert from 'node:assert/strict';
import { gymDayState, nextImportant, todayEventCounts } from '../js/lib/summary.js';
import { categoryMap } from '../js/lib/categories.js';
import { DEFAULT_CATEGORIES } from '../js/lib/constants.js';

const cats = categoryMap(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
const NOW = { date: '2031-05-07', time: '12:00' };
const ev = (id, categoryId, date, extra = {}) => ({ id, title: id, categoryId, date, time: null, endTime: null, endDate: null, status: 'pending', ...extra });

test('todayEventCounts: solo cuentan eventos, con total y hechos', () => {
  const items = [{ kind: 'class', ref: {} }, { kind: 'event', ref: { status: 'done' } }, { kind: 'event', ref: { status: 'pending' } }, { kind: 'gym', ref: {} }];
  assert.deepEqual(todayEventCounts(items), { total: 2, done: 1 });
  assert.deepEqual(todayEventCounts([]), { total: 0, done: 0 });
});

test('nextImportant: el más cercano de prioridad alta, ni vencido ni hecho ni de prioridad normal', () => {
  const list = [
    ev('entrega', 'cat-delivery', '2031-05-08'),
    ev('examen-lejos', 'cat-exam', '2031-05-20'),
    ev('examen-cerca', 'cat-exam', '2031-05-10'),
    ev('examen-pasado', 'cat-exam', '2031-05-01'),
    ev('examen-hecho', 'cat-exam', '2031-05-09', { status: 'done' }),
    ev('defensa', 'cat-defense', '2031-05-12'),
  ];
  const m = nextImportant(list, cats, NOW);
  assert.equal(m.event.id, 'examen-cerca');
  assert.ok(m.text.length > 0);
  assert.equal(nextImportant([ev('e', 'cat-delivery', '2031-05-09')], cats, NOW), null);
  assert.equal(nextImportant([], cats, NOW), null);
});

test('gymDayState: descanso, hecho, pendiente (hoy o futuro) y fallado', () => {
  assert.equal(gymDayState({ planned: false }), 'rest');
  assert.equal(gymDayState({ planned: true, done: true }), 'done');
  assert.equal(gymDayState({ planned: true, done: false, today: true }), 'pending');
  assert.equal(gymDayState({ planned: true, done: false, future: true }), 'pending');
  assert.equal(gymDayState({ planned: true, done: false }), 'missed');
});
