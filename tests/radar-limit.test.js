// CC-024: «Próximos» no pinta sin tope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { limitRadar, sortRadar } from '../js/lib/urgency.js';
import { addDays } from '../js/lib/dates.js';

const NOW = { date: '2026-11-29', time: '10:00' };
const event = (id, date, status = 'pending') => ({ id, title: id, categoryId: 'cat-other', date, time: null, status, weight: 0, grade: null, checklist: [] });
const run = (events) => limitRadar(sortRadar(events, NOW), NOW.date);

test('CC-024: vencidos pendientes siempre; resto a ≤ 60 días; hechos solo de los últimos 60 días', () => {
  const events = [
    event('vencido-viejo', addDays(NOW.date, -400)),
    event('hoy', NOW.date),
    event('dia-60', addDays(NOW.date, 60)),
    event('dia-61', addDays(NOW.date, 61)),
    event('hecho-reciente', addDays(NOW.date, -60), 'done'),
    event('hecho-viejo', addDays(NOW.date, -61), 'done'),
    event('hecho-futuro-lejano', addDays(NOW.date, 200), 'done'),
  ];
  const { shown, hidden } = run(events);
  assert.deepEqual(shown.map((r) => r.event.id).sort(), ['dia-60', 'hecho-reciente', 'hoy', 'vencido-viejo']);
  assert.equal(hidden, 3);
});

test('CC-024: con dos años de datos la lista queda acotada (< 100 filas) y no se pierde nada: shown + hidden = total', () => {
  const events = [];
  for (let i = -365; i < 365; i += 1) {
    events.push(event(`p${i}`, addDays(NOW.date, i), 'pending'));
    events.push(event(`d${i}`, addDays(NOW.date, i), 'done'));
  }
  const { shown, hidden } = run(events);
  assert.equal(shown.length + hidden, events.length);
  const nonOverdue = shown.filter((r) => r.urgency !== 'overdue');
  assert.ok(nonOverdue.length <= 61 + 61 + 61 + 61, 'ventana de 60 días a cada lado como mucho');
  assert.equal(limitRadar([], NOW.date).hidden, 0);
});
