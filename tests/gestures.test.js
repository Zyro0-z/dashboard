import test from 'node:test';
import assert from 'node:assert/strict';
import { SHEET_CLOSE_DISTANCE, SWIPE_ACTION_DISTANCE, SWIPE_MAX, sheetDragResult, sheetOffset, swipeIntent, swipeOffset, swipeResult } from '../js/lib/gestures.js';

test('sheetOffset: solo hacia abajo', () => {
  assert.equal(sheetOffset(50), 50);
  assert.equal(sheetOffset(-30), 0);
  assert.equal(sheetOffset(0), 0);
});

test('sheetDragResult: cierra por distancia, por empujón rápido y vuelve si es corto o hacia arriba', () => {
  assert.equal(sheetDragResult({ dy: SHEET_CLOSE_DISTANCE, dt: 2000, height: 800 }), 'close');
  assert.equal(sheetDragResult({ dy: SHEET_CLOSE_DISTANCE - 1, dt: 2000, height: 800 }), 'snap');
  assert.equal(sheetDragResult({ dy: 60, dt: 80, height: 800 }), 'close', 'empujón rápido');
  assert.equal(sheetDragResult({ dy: 60, dt: 400, height: 800 }), 'snap');
  assert.equal(sheetDragResult({ dy: 20, dt: 10, height: 800 }), 'snap', 'rápido pero casi sin recorrido');
  assert.equal(sheetDragResult({ dy: -200, dt: 100, height: 800 }), 'snap');
  assert.equal(sheetDragResult({ dy: 0, dt: 100, height: 800 }), 'snap');
  // sheet bajito: el umbral es el 30 % de su alto
  assert.equal(sheetDragResult({ dy: 60, dt: 2000, height: 200 }), 'close');
  assert.equal(sheetDragResult({ dy: 59, dt: 2000, height: 200 }), 'snap');
});

test('swipeIntent: espera a moverse, distingue scroll vertical de deslizamiento horizontal', () => {
  assert.equal(swipeIntent(3, 2), null);
  assert.equal(swipeIntent(30, 4), 'horizontal');
  assert.equal(swipeIntent(-30, 4), 'horizontal');
  assert.equal(swipeIntent(4, 30), 'vertical');
  assert.equal(swipeIntent(20, 18), 'vertical', 'diagonal: gana el scroll');
  assert.equal(swipeIntent(0, 12), 'vertical');
});

test('swipeOffset: respeta direcciones permitidas y pone resistencia tras el recorrido máximo', () => {
  assert.equal(swipeOffset(40), 40);
  assert.equal(swipeOffset(-40), -40);
  assert.equal(swipeOffset(40, { canComplete: false }), 0);
  assert.equal(swipeOffset(-40, { canDelete: false }), 0);
  assert.equal(swipeOffset(SWIPE_MAX), SWIPE_MAX);
  const beyond = swipeOffset(SWIPE_MAX + 100);
  assert.ok(beyond > SWIPE_MAX && beyond < SWIPE_MAX + 100);
  assert.equal(swipeOffset(-(SWIPE_MAX + 100)), -beyond);
});

test('swipeResult: derecha completa, izquierda borra, corto no hace nada y el empujón rápido sí', () => {
  assert.equal(swipeResult(SWIPE_ACTION_DISTANCE, 1000), 'complete');
  assert.equal(swipeResult(-SWIPE_ACTION_DISTANCE, 1000), 'delete');
  assert.equal(swipeResult(SWIPE_ACTION_DISTANCE - 1, 1000), null);
  assert.equal(swipeResult(40, 50), 'complete', 'empujón rápido');
  assert.equal(swipeResult(-40, 50), 'delete');
  assert.equal(swipeResult(20, 5), null, 'rápido pero casi sin recorrido');
  assert.equal(swipeResult(100, 1000, { canComplete: false }), null);
  assert.equal(swipeResult(-100, 1000, { canDelete: false }), null);
  assert.equal(swipeResult(0, 100), null);
});

test('pull: resistencia, tope y estados', async () => {
  const { PULL_MAX, PULL_THRESHOLD, pullOffset, pullState } = await import('../js/lib/gestures.js');
  assert.equal(pullOffset(-20), 0);
  assert.equal(pullOffset(0), 0);
  assert.ok(pullOffset(100) < 100 && pullOffset(100) > 0);
  assert.equal(pullOffset(10_000), PULL_MAX);
  assert.equal(pullState(0), 'idle');
  assert.equal(pullState(PULL_THRESHOLD - 1), 'pulling');
  assert.equal(pullState(PULL_THRESHOLD), 'ready');
});
