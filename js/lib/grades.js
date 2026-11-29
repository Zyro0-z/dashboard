// Calculadora de nota por asignatura.
//
//   acumulada      = Σ(peso · nota) / 100            (solo hitos con calificación)
//   pesoEvaluado   = Σ pesos de hitos con calificación
//   pesoRestante   = max(0, 100 − pesoEvaluado)
//   necesaria(obj) = (obj − acumulada) / (pesoRestante / 100)
//
// Estado por objetivo: 'achieved' | 'reachable' | 'impossible' (necesaria > 10).
// Estado global: 'overweight' (Σ pesos de TODOS los hitos > 100) |
//                'no-remaining' (no queda peso por evaluar) | 'ok'.
// plan: 'incomplete' si los pesos de todos los hitos suman menos de 100, si no 'complete'.

import { DEFAULT_TARGETS, PASS_GRADE } from './constants.js';

const EPS = 1e-9;
const MAX_GRADE = 10;

export const round2 = (n) => Math.round(n * 100) / 100;

const hasGrade = (m) => typeof m.grade === 'number' && Number.isFinite(m.grade);
const weightOf = (m) => (typeof m.weight === 'number' && Number.isFinite(m.weight) ? m.weight : 0);

/**
 * @param {{weight:number, grade:number|null}[]} milestones hitos de UNA asignatura
 * @param {number[]} extraTargets objetivos configurables (además del 5)
 */
export function subjectGrade(milestones, extraTargets = DEFAULT_TARGETS) {
  const graded = milestones.filter(hasGrade);
  const accumulated = graded.reduce((sum, m) => sum + (weightOf(m) * m.grade) / 100, 0);
  const gradedWeight = graded.reduce((sum, m) => sum + weightOf(m), 0);
  const totalWeight = milestones.reduce((sum, m) => sum + weightOf(m), 0);
  const remainingWeight = Math.max(0, 100 - gradedWeight);
  const unplannedWeight = Math.max(0, 100 - totalWeight);

  let state = 'ok';
  if (totalWeight > 100 + EPS) state = 'overweight';
  else if (remainingWeight <= EPS) state = 'no-remaining';

  const targets = [PASS_GRADE, ...extraTargets].map((target) => computeTarget(target, accumulated, remainingWeight));

  return {
    accumulated,
    gradedWeight,
    gradedCount: graded.length,
    totalWeight,
    remainingWeight,
    unplannedWeight,
    state,
    plan: unplannedWeight > EPS ? 'incomplete' : 'complete',
    targets,
  };
}

export function computeTarget(target, accumulated, remainingWeight) {
  if (accumulated + EPS >= target) return { target, needed: 0, state: 'achieved' };
  if (remainingWeight <= EPS) return { target, needed: null, state: 'impossible' };
  const needed = (target - accumulated) / (remainingWeight / 100);
  if (needed > MAX_GRADE + EPS) return { target, needed, state: 'impossible' };
  return { target, needed, state: 'reachable' };
}
