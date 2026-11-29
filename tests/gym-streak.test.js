// CC-050: racha y resumen semanal de gimnasio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gymStreak, gymWeek } from '../js/lib/gym.js';

// Lunes, miércoles y viernes de entreno; el resto, descanso.
const routine = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, name: 'Rutina', time: '18:00', rest: ![1, 3, 5].includes(weekday) }));
// Semana del 2 al 8 de marzo de 2026 (lunes 2).
const done = (...d) => new Set(d);

test('la racha cuenta sesiones seguidas; el descanso no la rompe', () => {
  assert.deepEqual(gymStreak(routine, done('2026-03-02', '2026-03-04', '2026-03-06'), '2026-03-07'), { current: 3, best: 3, todayPending: false });
});

test('hoy sin hacer no rompe la racha, pero un día anterior sin hacer sí', () => {
  const doneDays = done('2026-03-02', '2026-03-04');
  assert.deepEqual(gymStreak(routine, doneDays, '2026-03-06'), { current: 2, best: 2, todayPending: true });
  assert.equal(gymStreak(routine, doneDays, '2026-03-07').current, 0, 'el viernes 6 se quedó sin hacer');
});

test('mejor racha histórica y rutina vacía', () => {
  const doneDays = done('2026-02-02', '2026-02-04', '2026-02-06', '2026-02-09', '2026-02-16');
  const r = gymStreak(routine, doneDays, '2026-02-18');
  assert.deepEqual([r.current, r.best], [1, 4]);
  assert.deepEqual(gymStreak([], done('2026-03-02'), '2026-03-02'), { current: 0, best: 0, todayPending: false });
  assert.deepEqual(gymStreak(routine, done(), '2026-03-02'), { current: 0, best: 0, todayPending: true });
});

test('resumen de la semana: planificadas, hechas y por día; empieza el lunes', () => {
  const w = gymWeek(routine, done('2026-03-02', '2026-03-04'), '2026-03-05');
  assert.deepEqual([w.start, w.planned, w.done], ['2026-03-02', 3, 2]);
  assert.deepEqual(w.days.map((d) => [d.planned, d.done]), [[true, true], [false, false], [true, true], [false, false], [true, false], [false, false], [false, false]]);
  assert.deepEqual(w.days.filter((d) => d.today).map((d) => d.date), ['2026-03-05']);
  assert.deepEqual(w.days.filter((d) => d.future).map((d) => d.date), ['2026-03-06', '2026-03-07', '2026-03-08']);
  assert.equal(gymWeek(routine, done(), '2026-03-08').start, '2026-03-02', 'el domingo sigue en la misma semana');
});
