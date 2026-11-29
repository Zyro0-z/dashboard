import test from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_MIN_WIDTH, layoutForWidth, pointerKind } from '../js/lib/layout.js';

test('layoutForWidth: escritorio desde 960 px', () => {
  assert.equal(DESKTOP_MIN_WIDTH, 960);
  assert.equal(layoutForWidth(390), 'compact');
  assert.equal(layoutForWidth(959), 'compact');
  assert.equal(layoutForWidth(960), 'regular');
  assert.equal(layoutForWidth(1920), 'regular');
});

test('pointerKind: fino solo con puntero preciso y hover', () => {
  assert.equal(pointerKind({ fine: true, hover: true }), 'fine');
  assert.equal(pointerKind({ fine: true, hover: false }), 'coarse');
  assert.equal(pointerKind({ fine: false, hover: true }), 'coarse');
  assert.equal(pointerKind(), 'coarse');
});
