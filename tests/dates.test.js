import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addMinutes, addMonths, compareDates, daysInMonth, diffDays, formatLongDate, formatMonthTitle, isValidDate,
  isValidTime, isoWeekday, minutesBetween, minutesToTime, nextWeekday, startOfMonth, timeToMinutes,
} from '../js/lib/dates.js';
import { createClock, parseSimulated } from '../js/lib/clock.js';

test('validación de fechas y horas', () => {
  assert.ok(isValidDate('2026-02-28'));
  assert.ok(!isValidDate('2026-02-29'));
  assert.ok(isValidDate('2028-02-29'));
  assert.ok(!isValidDate('2026-13-01'));
  assert.ok(!isValidDate('26-1-1'));
  assert.ok(isValidTime('00:00') && isValidTime('23:59'));
  assert.ok(!isValidTime('24:00') && !isValidTime('9:30'));
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
});

test('día de la semana ISO (1 = lunes … 7 = domingo)', () => {
  assert.equal(isoWeekday('2026-11-30'), 1); // lunes
  assert.equal(isoWeekday('2026-11-29'), 7); // domingo
  assert.equal(isoWeekday('1970-01-01'), 4); // jueves
  assert.equal(isoWeekday('2000-01-01'), 6); // sábado
  assert.equal(isoWeekday('1969-12-31'), 3); // antes de la época
});

test('addDays cruza mes, año y bisiestos', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-11-29', 0), '2026-11-29');
  assert.equal(addDays('2026-01-01', 365), '2027-01-01');
});

test('cambios de hora (DST) no afectan a la aritmética de días', () => {
  // Domingos de cambio en Europa: 2026-03-29 y 2026-10-25.
  assert.equal(addDays('2026-03-28', 1), '2026-03-29');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(addDays('2026-10-24', 2), '2026-10-26');
  assert.equal(diffDays('2026-03-28', '2026-03-30'), 2);
  assert.equal(diffDays('2026-10-24', '2026-10-26'), 2);
});

test('diffDays y compareDates', () => {
  assert.equal(diffDays('2026-11-29', '2026-12-02'), 3);
  assert.equal(diffDays('2026-12-02', '2026-11-29'), -3);
  assert.equal(compareDates('2026-01-01', '2026-01-02'), -1);
  assert.equal(compareDates('2026-01-02', '2026-01-02'), 0);
});

test('addMonths conserva el día o recorta al último', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
  assert.equal(addMonths('2026-03-10', -15), '2024-12-10');
  assert.equal(startOfMonth('2026-11-29'), '2026-11-01');
});

test('nextWeekday es estrictamente posterior', () => {
  assert.equal(nextWeekday('2026-11-29', 1), '2026-11-30'); // domingo → lunes
  assert.equal(nextWeekday('2026-11-30', 1), '2026-12-07'); // lunes → lunes siguiente
  assert.equal(nextWeekday('2026-12-02', 1), '2026-12-07');
});

test('horas y minutos', () => {
  assert.equal(timeToMinutes('08:30'), 510);
  assert.equal(minutesToTime(510), '08:30');
  assert.equal(minutesToTime(-5), '00:00');
  assert.equal(minutesToTime(9999), '23:59');
  assert.equal(minutesBetween('2026-11-29', '23:00', '2026-11-30', '01:00'), 120);
  assert.equal(minutesBetween('2026-11-30', '10:00', '2026-11-29', '10:00'), -1440);
  assert.deepEqual(addMinutes('2026-11-29', '23:30', 60), { date: '2026-11-30', time: '00:30' });
  assert.deepEqual(addMinutes('2026-11-29', '00:10', -20), { date: '2026-11-28', time: '23:50' });
  assert.throws(() => timeToMinutes('25:00'));
});

test('formato en español', () => {
  assert.equal(formatLongDate('2026-11-29'), 'domingo, 29 de noviembre');
  assert.equal(formatMonthTitle('2026-03-05'), 'marzo 2026');
});

test('reloj: ?now= congela el instante y se valida', () => {
  assert.deepEqual(parseSimulated('?now=2026-12-01T09:15'), { date: '2026-12-01', time: '09:15' });
  assert.equal(parseSimulated('?now=2026-12-01'), null);
  assert.equal(parseSimulated('?now=2026-02-30T09:15'), null);
  assert.equal(parseSimulated(''), null);

  const sim = createClock({ search: '?now=2026-12-01T09:15' });
  assert.ok(sim.isSimulated());
  assert.deepEqual(sim.now(), { date: '2026-12-01', time: '09:15', minutes: 555 });
  assert.equal(sim.utcStamp(), '20261201T091500Z');

  const real = createClock({ search: '', real: () => ({ date: '2026-05-05', time: '07:00' }) });
  assert.ok(!real.isSimulated());
  assert.equal(real.now().date, '2026-05-05');
});
