import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatNumber, parseDecimal } from '../js/lib/format.js';

test('CC-030: parseDecimal solo acepta dígitos con coma o punto decimal', () => {
  assert.equal(parseDecimal('7,5'), 7.5);
  assert.equal(parseDecimal('7.5'), 7.5);
  assert.equal(parseDecimal(' 10 '), 10);
  assert.equal(parseDecimal('0'), 0);
  assert.equal(parseDecimal(8), 8);
  for (const bad of ['1e1', '0x5', '7.5.1', 'Infinity', '1_0', '-1', '+5', '.5', '5.', '', '  ', 'abc', '1,2,3', '١٢']) {
    assert.equal(parseDecimal(bad), null, bad);
  }
  assert.equal(parseDecimal(NaN), null);
  assert.equal(parseDecimal(undefined), null);
  assert.equal(parseDecimal(null), null);
});

test('formatNumber y formatDuration', () => {
  assert.equal(formatNumber(7.5), '7,5');
  assert.equal(formatNumber(null), '');
  assert.equal(formatDuration(0), 'menos de 1 min');
  assert.equal(formatDuration(195), '3 h 15 min');
  assert.equal(formatDuration(3000), '2 d 2 h');
});
