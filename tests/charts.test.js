import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceLevel, gradeLevel, percent, sparkline, termSummary, weightSegments } from '../js/lib/charts.js';

test('percent: acotado y sin NaN', () => {
  assert.equal(percent(5, 10), 50);
  assert.equal(percent(12, 10), 100);
  assert.equal(percent(-1, 10), 0);
  assert.equal(percent(NaN, 10), 0);
  assert.equal(percent(3, 0), 0);
});

test('gradeLevel: low < 5 <= mid < 7 <= high; sin nota = null', () => {
  assert.equal(gradeLevel(4.9), 'low');
  assert.equal(gradeLevel(5), 'mid');
  assert.equal(gradeLevel(6.99), 'mid');
  assert.equal(gradeLevel(7), 'high');
  assert.equal(gradeLevel(null), null);
});

test('weightSegments: por fecha, con tramo libre; escala si pasan de 100', () => {
  const s = weightSegments([
    { id: 'b', date: '2031-02-01', weight: 30, grade: null },
    { id: 'a', date: '2031-01-01', weight: 20, grade: 8 },
    { id: 'z', date: '2031-03-01', weight: 0, grade: null },
  ]);
  assert.deepEqual(s.map((x) => [x.id, x.state, x.level, x.x, x.width]), [['a', 'graded', 'high', 0, 20], ['b', 'pending', null, 20, 30], [null, 'free', null, 50, 50]]);
  const over = weightSegments([{ id: 'a', date: 'x', weight: 150, grade: 4 }, { id: 'b', date: 'y', weight: 50, grade: null }]);
  assert.equal(over.length, 2, 'sin tramo libre');
  assert.ok(Math.abs(over.reduce((sum, x) => sum + x.width, 0) - 100) < 1e-9);
  assert.deepEqual(weightSegments([]).map((x) => x.state), ['free']);
});

test('sparkline: un punto centrado, varios repartidos; la nota alta queda arriba (y menor)', () => {
  const one = sparkline([{ eventId: 'a', grade: 7 }]);
  assert.equal(one.points[0].x, 50);
  assert.equal(one.path, `M50 ${Math.round(one.points[0].y * 100) / 100}`);
  const many = sparkline([{ eventId: 'a', grade: 3 }, { eventId: 'b', grade: 9 }, { eventId: 'c', grade: 5 }]);
  assert.ok(many.points[1].y < many.points[0].y);
  assert.ok(many.points[0].x < many.points[1].x && many.points[1].x < many.points[2].x);
  assert.match(many.path, /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
  assert.ok(many.line > many.points[1].y && many.line < many.points[0].y);
  assert.deepEqual(sparkline([]).points, []);
});

test('termSummary: media de medias y aprobadas/en curso/en riesgo', () => {
  const rows = [
    { accumulated: 4, gradedWeight: 50, targets: [{ target: 5, state: 'reachable' }] }, // media 8
    { accumulated: 2, gradedWeight: 50, targets: [{ target: 5, state: 'impossible' }] }, // media 4
    { accumulated: 6, gradedWeight: 100, targets: [{ target: 5, state: 'achieved' }] }, // media 6
  ];
  const s = termSummary(rows);
  assert.equal(s.average, 6);
  assert.deepEqual([s.count, s.passed, s.open, s.risk], [3, 1, 1, 1]);
  assert.equal(termSummary([]).average, null);
});

test('attendanceLevel: 80 % o más es ok', () => {
  assert.equal(attendanceLevel(0.8), 'ok');
  assert.equal(attendanceLevel(0.79), 'low');
  assert.equal(attendanceLevel(null), null);
});
