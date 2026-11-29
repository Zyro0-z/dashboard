import test from 'node:test';
import assert from 'node:assert/strict';
import { ONBOARDING_STEPS, isEmptyData, onboardingDecision, stepAfter } from '../js/lib/onboarding.js';

test('isEmptyData: solo asignaturas, eventos y actividades cuentan', () => {
  assert.equal(isEmptyData({ subjects: [], events: [], activities: [], gymRoutine: [{}] }), true);
  assert.equal(isEmptyData({ subjects: [], events: [{}], activities: [] }), false);
  assert.equal(isEmptyData({}), true);
});

test('onboardingDecision: se muestra una vez, solo en el primer uso sin datos ni sincronización', () => {
  assert.equal(onboardingDecision({ seen: false, empty: true, connected: false }), 'show');
  assert.equal(onboardingDecision({ seen: true, empty: true, connected: false }), 'skip');
  assert.equal(onboardingDecision({ seen: false, empty: false, connected: false }), 'mark');
  assert.equal(onboardingDecision({ seen: false, empty: true, connected: true }), 'mark');
});

test('stepAfter: acotado a 1..3 (tres pasos como máximo)', () => {
  assert.equal(ONBOARDING_STEPS, 3);
  assert.equal(stepAfter(1, -1), 1);
  assert.equal(stepAfter(1, 1), 2);
  assert.equal(stepAfter(3, 1), 3);
});
