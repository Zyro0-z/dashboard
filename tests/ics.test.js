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

const refs = {
  subjects,
  categories: [
    { id: 'cat-exam', name: 'Examen', icon: 'cat-examen', color: 1, emphasis: 'high', graded: true, order: 1 },
    { id: 'cat-delivery', name: 'Entrega', icon: 'cat-entrega', color: 2, emphasis: 'normal', graded: true, order: 2 },
    { id: 'cat-medical', name: 'Cita médica', icon: 'cat-medico', color: 5, emphasis: 'normal', graded: false, order: 5 },
  ],
};
const ev = (extra) => ({
  id: 'e', title: 'T', categoryId: 'cat-delivery', date: '2026-12-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});

test('evento con hora y evento de día completo', () => {
  const ics = buildICS(
    [
      ev({ id: 'm1', subjectId: 's1', categoryId: 'cat-exam', title: 'Parcial 1', time: '09:00', weight: 30 }),
      ev({ id: 'm2', subjectId: 's1', title: 'Práctica; final', date: '2026-12-05', status: 'done', weight: 10, grade: 9, checklist: [{ id: 'c', text: 'Memoria', done: true }] }),
    ],
    refs,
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

test('CATEGORIES lleva el nombre de la categoría del usuario', () => {
  const ics = buildICS(
    [
      ev({ id: 'a', categoryId: 'cat-medical', title: 'Dentista', time: '17:00' }),
      ev({ id: 'b', categoryId: 'cat-exam', title: 'Final', subjectId: 's1' }),
    ],
    refs,
    { stamp },
  );
  assert.ok(ics.includes('CATEGORIES:Cita médica'));
  assert.ok(ics.includes('CATEGORIES:Examen'));
  assert.ok(ics.includes('SUMMARY:Cita médica: Dentista'));
  assert.ok(!ics.includes('SUMMARY:Cita médica: Dentista ('), 'sin asignatura no hay siglas');
});

test('exporta TODOS los eventos, con o sin asignatura, y una categoría borrada no rompe nada', () => {
  const ics = buildICS(
    [ev({ id: 'x1' }), ev({ id: 'x2', subjectId: 's1' }), ev({ id: 'x3', categoryId: 'cat-borrada', title: 'Huérfano' })],
    refs,
    { stamp },
  );
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  assert.ok(ics.includes('SUMMARY:Sin categoría: Huérfano'));
});

test('hora de fin y lugar: DTEND explícito y LOCATION escapado', () => {
  const ics = buildICS([ev({ id: 'f', title: 'Práctica', time: '18:00', endTime: '19:30', place: 'Autoescuela, Calle 3' })], refs, { stamp });
  assert.ok(ics.includes('DTSTART:20261201T180000'));
  assert.ok(ics.includes('DTEND:20261201T193000'));
  assert.ok(ics.includes('LOCATION:Autoescuela\\, Calle 3'));
});

test('evento a las 23:30 termina al día siguiente', () => {
  const ics = buildICS([ev({ id: 'm', date: '2026-12-31', time: '23:30' })], refs, { stamp });
  assert.ok(ics.includes('DTEND:20270101T003000'));
});

test('sin eventos produce un calendario válido y vacío', () => {
  const ics = buildICS([], refs, { stamp });
  assert.ok(!ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('END:VCALENDAR'));
});
