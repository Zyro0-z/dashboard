import test from 'node:test';
import assert from 'node:assert/strict';
import { alertInfo, classifyUrgency, sortRadar } from '../js/lib/urgency.js';
import { formatDuration, formatNumber, parseDecimal } from '../js/lib/format.js';

const now = { date: '2026-11-29', time: '10:00', minutes: 600 };
const m = (date, time, status = 'pending', extra = {}) => ({ id: `${date}${time}`, title: 't', date, time, status, ...extra });

test('clasificación de urgencia', () => {
  assert.equal(classifyUrgency(m('2026-11-28', null), now), 'overdue');
  assert.equal(classifyUrgency(m('2026-11-29', '09:00'), now), 'overdue'); // con hora, ya pasó
  assert.equal(classifyUrgency(m('2026-11-29', '11:00'), now), 'today');
  assert.equal(classifyUrgency(m('2026-11-29', null), now), 'today'); // sin hora vence a las 23:59
  assert.equal(classifyUrgency(m('2026-11-30', '09:00'), now), 'soon');
  assert.equal(classifyUrgency(m('2026-12-01', '09:00'), now), 'soon'); // 47 h
  assert.equal(classifyUrgency(m('2026-12-01', '11:00'), now), 'week'); // 49 h
  assert.equal(classifyUrgency(m('2026-12-06', '09:00'), now), 'week');
  assert.equal(classifyUrgency(m('2026-12-07', '09:00'), now), 'later');
  assert.equal(classifyUrgency(m('2026-11-01', null, 'done'), now), 'done');
});

test('orden del radar: vencidos, hoy, pronto, semana, después, entregados al final', () => {
  const list = [
    m('2026-12-20', null),
    m('2026-11-30', '08:00'),
    m('2026-11-20', null, 'done'),
    m('2026-11-25', null),
    m('2026-11-29', '18:00'),
    m('2026-12-03', null),
    m('2026-11-27', null),
    m('2026-11-10', null, 'done'),
  ];
  const rows = sortRadar(list, now);
  assert.deepEqual(rows.map((r) => r.urgency), ['overdue', 'overdue', 'today', 'soon', 'week', 'later', 'done', 'done']);
  assert.deepEqual(rows.slice(0, 2).map((r) => r.milestone.date), ['2026-11-25', '2026-11-27']);
  assert.deepEqual(rows.slice(6).map((r) => r.milestone.date), ['2026-11-20', '2026-11-10']); // recientes primero
});

test('textos de cuenta atrás', () => {
  const rows = sortRadar(
    [m('2026-11-26', null), m('2026-11-29', '09:30'), m('2026-11-29', '13:15'), m('2026-11-29', null), m('2026-11-30', null), m('2026-12-04', null), m('2026-12-01', '09:00')],
    now,
  );
  const text = Object.fromEntries(rows.map((r) => [`${r.milestone.date}${r.milestone.time ?? ''}`, r.text]));
  assert.equal(text['2026-11-26'], 'Vencido hace 3 d');
  assert.equal(text['2026-11-2909:30'], 'Vencido hace 30 min');
  assert.equal(text['2026-11-2913:15'], 'Hoy · en 3 h 15 min');
  assert.equal(text['2026-11-29'], 'Hoy');
  assert.equal(text['2026-11-30'], 'Mañana');
  assert.equal(text['2026-12-04'], 'En 5 d');
  assert.equal(text['2026-12-0109:00'], 'En 1 d 23 h');
});

test('banner de alerta: hoy tiene prioridad sobre próximas 48 h', () => {
  assert.equal(alertInfo([m('2026-12-20', null)], now), null);
  assert.equal(alertInfo([m('2026-11-28', null)], now), null); // vencido no cuenta
  assert.equal(alertInfo([m('2026-11-30', '09:00', 'done')], now), null);
  assert.equal(alertInfo([m('2026-11-30', '09:00')], now).state, 'soon');
  const both = alertInfo([m('2026-11-30', '09:00'), m('2026-11-29', '20:00')], now);
  assert.equal(both.state, 'today');
  assert.equal(both.items[0].milestone.time, '20:00'); // el más cercano primero
});

test('formato de duración y números', () => {
  assert.equal(formatDuration(0), 'menos de 1 min');
  assert.equal(formatDuration(45), '45 min');
  assert.equal(formatDuration(60), '1 h');
  assert.equal(formatDuration(195), '3 h 15 min');
  assert.equal(formatDuration(1440), '1 d');
  assert.equal(formatDuration(3000), '2 d 2 h');
  assert.equal(formatNumber(7.5), '7,5');
  assert.equal(formatNumber(6.25), '6,25');
  assert.equal(formatNumber(6.2512), '6,25');
  assert.equal(formatNumber(10), '10');
  assert.equal(parseDecimal('7,5'), 7.5);
  assert.equal(parseDecimal(' 7.5 '), 7.5);
  assert.equal(parseDecimal(''), null);
  assert.equal(parseDecimal('abc'), null);
});
