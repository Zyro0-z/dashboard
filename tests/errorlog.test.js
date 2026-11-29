import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ERRORS, clearErrors, describeError, getErrors, logError, onErrorLog } from '../js/lib/errorlog.js';

test('describeError: errores, cadenas, objetos y ciclos', () => {
  assert.equal(describeError(new TypeError('x')), 'TypeError: x');
  assert.equal(describeError('texto'), 'texto');
  assert.equal(describeError({ a: 1 }), '{"a":1}');
  const cyc = {};
  cyc.self = cyc;
  assert.equal(describeError(cyc), 'Error desconocido');
  assert.ok(describeError('x'.repeat(1000)).length <= 300);
});

test('buffer circular: conserva los últimos 50 y avisa a los suscriptores', () => {
  clearErrors();
  let calls = 0;
  const off = onErrorLog(() => (calls += 1));
  for (let i = 0; i < MAX_ERRORS + 5; i++) logError('test', `e${i}`, '10:00');
  const list = getErrors();
  assert.equal(list.length, MAX_ERRORS);
  assert.equal(list[0].message, 'e5');
  assert.equal(list.at(-1).message, `e${MAX_ERRORS + 4}`);
  assert.equal(calls, MAX_ERRORS + 5);
  off();
  clearErrors();
  assert.equal(getErrors().length, 0);
});
