import test from 'node:test';
import assert from 'node:assert/strict';
import { buildICS, escapeText, foldLine } from '../js/lib/ics.js';

const subjects = [{ id: 's1', name: 'Cálculo', code: 'CAL' }];
const stamp = '20261129T100000Z';

test('escapa texto según RFC 5545', () => {
  assert.equal(escapeText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});

test('pliega líneas largas a 75 octetos sin partir caracteres multibyte', () => {
  const long = `SUMMARY:${'ñ'.repeat(100)}`;
  const folded = foldLine(long);
  const physical = folded.split('\r\n');
  assert.ok(physical.length > 1);
  const enc = new TextEncoder();
  physical.forEach((l, i) => assert.ok(enc.encode(l).length <= 75, `línea ${i}`));
  assert.ok(physical.slice(1).every((l) => l.startsWith(' ')));
  assert.equal(physical.map((l, i) => (i ? l.slice(1) : l)).join(''), long);
});

test('evento con hora y evento de día completo', () => {
  const ics = buildICS(
    [
      { id: 'm1', subjectId: 's1', type: 'exam', title: 'Parcial 1', date: '2026-12-01', time: '09:00', status: 'pending', weight: 30, grade: null, checklist: [] },
      { id: 'm2', subjectId: 's1', type: 'delivery', title: 'Práctica; final', date: '2026-12-05', time: null, status: 'done', weight: 10, grade: 9, checklist: [{ id: 'c', text: 'Memoria', done: true }] },
    ],
    subjects,
    { stamp },
  );

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'todas las líneas terminan en CRLF');
  assert.ok(ics.includes('UID:m1@panel-personal'));
  assert.ok(ics.includes('DTSTAMP:20261129T100000Z'));
  assert.ok(ics.includes('DTSTART:20261201T090000'));
  assert.ok(ics.includes('DTEND:20261201T100000'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261205'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261206'));
  assert.ok(ics.includes('SUMMARY:Examen: Parcial 1 (CAL)'));
  assert.ok(ics.includes('SUMMARY:Entrega: Práctica\\; final (CAL)'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  // Solo el pendiente lleva alarma.
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 1);
});

test('evento a las 23:30 termina al día siguiente', () => {
  const ics = buildICS(
    [{ id: 'm', subjectId: 's1', type: 'work', title: 'T', date: '2026-12-31', time: '23:30', status: 'pending', weight: 0, grade: null, checklist: [] }],
    subjects,
    { stamp },
  );
  assert.ok(ics.includes('DTEND:20270101T003000'));
});

test('sin hitos produce un calendario válido y vacío', () => {
  const ics = buildICS([], subjects, { stamp });
  assert.ok(!ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('END:VCALENDAR'));
});
