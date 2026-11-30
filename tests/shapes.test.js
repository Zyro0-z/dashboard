import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, shapeOf } from '../js/lib/shapes.js';
import { CATEGORY_COLORS } from '../js/lib/constants.js';

test('AG-013: cada color de categoría tiene forma; hay al menos 6 formas distintas', () => {
  const shapes = CATEGORY_COLORS.map(shapeOf);
  assert.ok(shapes.every((s) => SHAPES.includes(s)));
  assert.ok(new Set(shapes).size >= 6);
  assert.equal(shapeOf('3'), shapeOf(3));
});

test('AG-013: valores no válidos no tienen forma', () => {
  for (const v of [0, -1, 1.5, 'x', null, undefined, '']) assert.equal(shapeOf(v), null, String(v));
});
