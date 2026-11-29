import test from 'node:test';
import assert from 'node:assert/strict';
import { createClock } from '../js/lib/clock.js';

test('CC-007: los sellos de sincronización (nowMs) son siempre tiempo real, también con ?now=', () => {
  const real = 1_800_000_000_000;
  const sim = createClock({ search: '?now=2027-06-01T10:00', realEpochMs: () => real });
  assert.equal(sim.isSimulated(), true);
  assert.deepEqual(sim.now(), { date: '2027-06-01', time: '10:00', minutes: 600 }, 'lo que se ve sí está congelado');
  assert.equal(sim.nowMs(), real, 'pero los sellos no');
  assert.equal(createClock({ search: '', realEpochMs: () => real }).nowMs(), real);
});
