// CC-045: periodos de exámenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { daysToPeriod, nextPeriod, periodOn, periodState, periodsOfTerm } from '../js/lib/periods.js';
import { dayInfo } from '../js/lib/calendar.js';
import { normalizeExamPeriod, validateExamPeriod } from '../js/lib/model.js';

const p = (id, term, start, end, name = '') => ({ id, term, name, start, end });
const list = [p('b', 'Q2', '2027-05-24', '2027-06-14', 'Finales'), p('a', 'Q1', '2027-01-11', '2027-02-01', 'Parciales')];

test('periodo en una fecha (límites incluidos) y por cuatrimestre', () => {
  assert.equal(periodOn('2027-01-11', list).id, 'a');
  assert.equal(periodOn('2027-02-01', list).id, 'a');
  assert.equal(periodOn('2027-02-02', list), null);
  assert.deepEqual(periodsOfTerm(list, 'Q2').map((x) => x.id), ['b']);
});

test('estado y cuenta atrás; siguiente periodo', () => {
  assert.deepEqual([periodState(list[1], '2027-01-01'), periodState(list[1], '2027-01-20'), periodState(list[1], '2027-03-01')], ['upcoming', 'active', 'past']);
  assert.deepEqual([daysToPeriod(list[1], '2027-01-01'), daysToPeriod(list[1], '2027-01-20'), daysToPeriod(list[1], '2027-03-01')], [10, 0, null]);
  assert.equal(nextPeriod(list, '2027-02-10').id, 'b');
  assert.equal(nextPeriod(list, '2028-01-01'), null);
});

test('validación del periodo', () => {
  assert.deepEqual(validateExamPeriod(normalizeExamPeriod(p('x', 'Q1', '2027-01-11', '2027-02-01'))), []);
  assert.ok(validateExamPeriod(p('x', 'Q3', '2027-01-11', '2027-02-01')).length);
  assert.ok(validateExamPeriod(p('x', 'Q1', '2027-02-01', '2027-01-11')).length);
  assert.ok(validateExamPeriod(p('x', 'Q1', '2027-01-01', '2027-12-31')).length);
});

test('el calendario marca los días del periodo', () => {
  assert.equal(dayInfo('2027-01-15', { examPeriods: list }).period, true);
  assert.equal(dayInfo('2027-03-15', { examPeriods: list }).period, false);
});
