// Cambio de hora de Europa/Madrid (CC-015): las cuentas atrás cuentan minutos reales, no civiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isDstMadrid, lastSunday, realMinutesBetween } from '../js/lib/dates.js';
import { classifyUrgency, minutesUntil } from '../js/lib/urgency.js';

/** Minutos reales calculados con Intl (referencia independiente del código bajo prueba). */
function intlMinutes(d1, t1, d2, t2) {
  const instant = (d, t) => {
    const guess = Date.parse(`${d}T${t}:00Z`);
    for (const offset of [3600000, 7200000]) {
      const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .format(guess - offset).replace(' ', 'T');
      if (shown === `${d}T${t}`) return guess - offset;
    }
    return NaN;
  };
  return (instant(d2, t2) - instant(d1, t1)) / 60000;
}

test('último domingo de marzo y de octubre', () => {
  assert.equal(lastSunday(2026, 3), '2026-03-29');
  assert.equal(lastSunday(2026, 10), '2026-10-25');
  assert.equal(lastSunday(2027, 3), '2027-03-28');
  assert.equal(lastSunday(2028, 10), '2028-10-29');
});

test('isDstMadrid: invierno, verano y los límites', () => {
  assert.equal(isDstMadrid('2026-01-15', '12:00'), false);
  assert.equal(isDstMadrid('2026-07-15', '12:00'), true);
  assert.equal(isDstMadrid('2026-03-29', '01:59'), false);
  assert.equal(isDstMadrid('2026-03-29', '03:00'), true);
  assert.equal(isDstMadrid('2026-10-25', '02:30'), true);
  assert.equal(isDstMadrid('2026-10-25', '03:00'), false);
});

test('CC-015: minutos reales en las dos noches de cambio de hora', () => {
  assert.equal(realMinutesBetween('2026-03-29', '01:30', '2026-03-29', '04:30'), 120);
  assert.equal(realMinutesBetween('2026-10-25', '01:30', '2026-10-25', '04:30'), 240);
  assert.equal(realMinutesBetween('2026-03-28', '23:00', '2026-03-29', '09:00'), 9 * 60);
  assert.equal(realMinutesBetween('2026-10-24', '23:00', '2026-10-25', '09:00'), 11 * 60);
});

test('CC-015: coincide con Intl en un barrido de fechas alrededor de ambos cambios', () => {
  const pairs = [];
  for (const day of ['2026-03-28', '2026-03-29', '2026-03-30', '2026-10-24', '2026-10-25', '2026-10-26', '2027-03-28', '2027-10-31']) {
    for (const t of ['00:00', '01:30', '03:30', '12:00', '23:59']) pairs.push([day, t]);
  }
  for (const [d1, t1] of pairs) {
    for (const [d2, t2] of pairs) {
      const expected = intlMinutes(d1, t1, d2, t2);
      if (Number.isNaN(expected)) continue; // hora inexistente (02:xx de marzo) o ambigua
      assert.equal(realMinutesBetween(d1, t1, d2, t2), expected, `${d1} ${t1} → ${d2} ${t2}`);
    }
  }
});

test('CC-015: fuera de los cambios de hora coincide con la aritmética civil', () => {
  assert.equal(realMinutesBetween('2026-05-01', '10:00', '2026-05-03', '12:30'), 2 * 1440 + 150);
  assert.equal(realMinutesBetween('2026-12-31', '23:30', '2027-01-01', '00:15'), 45);
});

test('CC-015: minutesUntil usa minutos reales', () => {
  const now = { date: '2026-03-29', time: '01:30', minutes: 90 };
  const event = { id: 'x', title: 't', date: '2026-03-29', time: '04:30', endTime: null, status: 'pending', categoryId: 'c' };
  assert.equal(minutesUntil(event, now), 120);
  assert.equal(classifyUrgency(event, now), 'today');
});
