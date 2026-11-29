import test from 'node:test';
import assert from 'node:assert/strict';
import { round2, subjectGrade } from '../js/lib/grades.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
const target = (r, t) => r.targets.find((x) => x.target === t);

test('nota acumulada = Σ(peso·nota)/100 solo sobre hitos con calificación', () => {
  const r = subjectGrade([
    { weight: 40, grade: 8.5 },
    { weight: 10, grade: 9 },
    { weight: 20, grade: 8 },
    { weight: 30, grade: null }, // sin calificar
  ]);
  close(r.accumulated, 5.9);
  assert.equal(r.gradedWeight, 70);
  assert.equal(r.remainingWeight, 30);
  assert.equal(r.state, 'ok');
  assert.equal(r.plan, 'complete');
});

test('objetivos: conseguido, alcanzable e inalcanzable', () => {
  const r = subjectGrade([
    { weight: 40, grade: 8.5 },
    { weight: 10, grade: 9 },
    { weight: 20, grade: 8 },
    { weight: 30, grade: null },
  ]);
  assert.equal(target(r, 5).state, 'achieved');
  assert.equal(target(r, 7).state, 'reachable');
  close(target(r, 7).needed, (7 - 5.9) / 0.3);
  assert.equal(target(r, 9).state, 'impossible'); // (9-5.9)/0.3 = 10.33
  assert.ok(target(r, 9).needed > 10);
});

test('objetivo inalcanzable con nota baja', () => {
  const r = subjectGrade([
    { weight: 30, grade: 3 },
    { weight: 30, grade: 4 },
    { weight: 40, grade: null },
  ]);
  close(r.accumulated, 2.1);
  assert.equal(target(r, 5).state, 'reachable');
  close(round2(target(r, 5).needed), 7.25);
  assert.equal(target(r, 7).state, 'impossible');
});

test('exactamente 10 necesario sigue siendo alcanzable', () => {
  const r = subjectGrade([{ weight: 50, grade: 0 }, { weight: 50, grade: null }]);
  // acumulado 0, restante 50 → para aprobar hace falta 10.
  assert.equal(target(r, 5).state, 'reachable');
  close(target(r, 5).needed, 10);
});

test('pesos > 100 → overweight', () => {
  const r = subjectGrade([{ weight: 40, grade: 6 }, { weight: 30, grade: 7 }, { weight: 40, grade: null }]);
  assert.equal(r.state, 'overweight');
});

test('sin peso por evaluar → no-remaining, y objetivos no logrados son imposibles', () => {
  const r = subjectGrade([{ weight: 60, grade: 5.5 }, { weight: 40, grade: 8 }]);
  assert.equal(r.state, 'no-remaining');
  assert.equal(r.remainingWeight, 0);
  close(r.accumulated, 6.5);
  assert.equal(target(r, 5).state, 'achieved');
  assert.equal(target(r, 7).state, 'impossible');
  assert.equal(target(r, 7).needed, null);
});

test('pesos incompletos → plan incomplete', () => {
  const r = subjectGrade([{ weight: 25, grade: null }, { weight: 15, grade: null }]);
  assert.equal(r.plan, 'incomplete');
  assert.equal(r.unplannedWeight, 60);
  assert.equal(r.state, 'ok');
  close(target(r, 5).needed, 5); // sin notas: se necesita un 5 sobre el 100 % restante
});

test('sin hitos', () => {
  const r = subjectGrade([]);
  assert.equal(r.accumulated, 0);
  assert.equal(r.remainingWeight, 100);
  assert.equal(r.plan, 'incomplete');
});

test('objetivos configurables', () => {
  const r = subjectGrade([{ weight: 50, grade: 6 }, { weight: 50, grade: null }], [6, 8]);
  assert.deepEqual(r.targets.map((t) => t.target), [5, 6, 8]);
  assert.equal(target(r, 6).state, 'reachable');
  close(target(r, 8).needed, 10); // (8-3)/0.5
});
