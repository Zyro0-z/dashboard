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

// ---------- Ronda 2: varios días, recurrencia, excepciones, alarma y sin fecha ----------

const base = (extra) => ({
  id: 'r', title: 'T', categoryId: 'cat-exam', date: '2026-01-31', endDate: null, time: null, endTime: null, repeat: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], ...extra,
});
const grab = (ics, re) => ics.split('\r\n').filter((l) => re.test(l));

test('varios días de día completo: DTEND es el día siguiente al último', () => {
  const ics = buildICS([base({ id: 'v', date: '2026-12-18', endDate: '2026-12-20' })], refs, { stamp });
  assert.deepEqual(grab(ics, /^DT(START|END)/), ['DTSTART;VALUE=DATE:20261218', 'DTEND;VALUE=DATE:20261221']);
});

test('nocturno 22:00–01:00 con fin al día siguiente y varios días con hora', () => {
  const night = buildICS([base({ id: 'n', date: '2026-06-10', endDate: '2026-06-11', time: '22:00', endTime: '01:00' })], refs, { stamp });
  assert.deepEqual(grab(night, /^DT(START|END)/), ['DTSTART:20260610T220000', 'DTEND:20260611T010000']);
  const trip = buildICS([base({ id: 't', date: '2026-12-18', endDate: '2026-12-20', time: '07:10' })], refs, { stamp });
  assert.deepEqual(grab(trip, /^DTEND/), ['DTEND:20261220T235900']);
});

test('recurrentes: RRULE exacta (con UNTIL) y RDATE cuando el día no existe todos los meses', () => {
  const weekly = buildICS([base({ id: 'w', date: '2026-03-02', repeat: { freq: 'weekly', every: 2, until: '2026-06-01' } })], refs, { stamp });
  assert.deepEqual(grab(weekly, /^RRULE/), ['RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20260601']);
  const monthly = buildICS([base({ id: 'm', date: '2026-01-31', time: '09:00', repeat: { freq: 'monthly', every: 1, until: '2026-04-30' } })], refs, { stamp });
  assert.deepEqual(grab(monthly, /^RRULE/), []);
  assert.deepEqual(grab(monthly, /^RDATE/), ['RDATE:20260228T090000,20260331T090000,20260430T090000']);
  const yearly = buildICS([base({ id: 'y', date: '2026-05-04', repeat: { freq: 'yearly', every: 1, until: null } })], refs, { stamp });
  assert.deepEqual(grab(yearly, /^RRULE/), ['RRULE:FREQ=YEARLY;INTERVAL=1']);
});

test('excepciones: saltada → EXDATE; movida → EXDATE y un VEVENT suelto en su nueva fecha', () => {
  const exceptions = [
    { id: 'x1', eventId: 'w', date: '2026-03-16', kind: 'cancel' },
    { id: 'x2', eventId: 'w', date: '2026-03-30', kind: 'move', toDate: '2026-04-01', start: '', end: '', room: 'Aula 2' },
    { id: 'x3', eventId: 'w', date: '2026-03-09', kind: 'done' },
  ];
  const ics = buildICS([base({ id: 'w', date: '2026-03-02', repeat: { freq: 'weekly', every: 1, until: null } })], { ...refs, exceptions }, { stamp });
  assert.deepEqual(grab(ics, /^EXDATE/), ['EXDATE;VALUE=DATE:20260316,20260330']);
  assert.equal(grab(ics, /^BEGIN:VEVENT/).length, 2);
  assert.ok(grab(ics, /^UID/).includes('UID:w-2026-03-30@panel-personal'));
  assert.ok(grab(ics, /^LOCATION/).includes('LOCATION:Aula 2'));
});

test('sin fecha no se exporta; la alarma es configurable o se omite', () => {
  assert.equal(grab(buildICS([base({ id: 'u', date: null })], refs, { stamp }), /^BEGIN:VEVENT/).length, 0);
  const at = (alarmMin) => grab(buildICS([base({ id: 'a' })], refs, { stamp, alarmMin }), /^TRIGGER/);
  assert.deepEqual(at(undefined), ['TRIGGER:-P1D']);
  assert.deepEqual(at(0), ['TRIGGER:PT0S']);
  assert.deepEqual(at(15), ['TRIGGER:-PT15M']);
  assert.deepEqual(at(60), ['TRIGGER:-PT1H']);
  assert.deepEqual(at(2880), ['TRIGGER:-P2D']);
  assert.deepEqual(at(null), []);
});

test('alarma configurable: preferencia -1 = sin alarma; evento suelto con su alarma y sin fecha → null', async () => {
  const { alarmFromPref, buildEventICS } = await import('../js/lib/ics.js');
  assert.deepEqual([-1, 0, 15, 1440, undefined].map(alarmFromPref), [null, 0, 15, 1440, null]);
  const one = buildEventICS(base({ id: 'solo' }), refs, { stamp, alarmMin: 60 });
  assert.equal(grab(one, /^BEGIN:VEVENT/).length, 1);
  assert.deepEqual(grab(one, /^TRIGGER/), ['TRIGGER:-PT1H']);
  assert.equal(buildEventICS(base({ id: 'u', date: null }), refs, { stamp }), null);
  assert.deepEqual(grab(buildEventICS(base({ id: 'h', status: 'done' }), refs, { stamp }), /^TRIGGER/), [], 'un evento hecho no avisa');
});
