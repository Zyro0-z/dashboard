// CC-038: lector de .ics propio y plan de importación.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseICS, parseProperty, unescapeText, unfold } from '../js/lib/icsparse.js';
import { eventIdFor, planImport } from '../js/lib/icsimport.js';
import { buildICS } from '../js/lib/ics.js';

const CRLF = '\r\n';
const cal = (...lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join(CRLF) + CRLF;
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join(CRLF);
// Hora local del «dispositivo» fija para que las pruebas no dependan de la zona de la máquina.
const toLocal = (tz) => (ms) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};
const madrid = toLocal('Europe/Madrid');
const parse = (text, options) => parseICS(text, { toLocal: madrid, ...options });
const categories = [
  { id: 'cat-exam', name: 'Examen', icon: 'cat-examen', color: 1, emphasis: 'high', graded: true, order: 1 },
  { id: 'cat-other', name: 'Otro', icon: 'cat-otro', color: 8, emphasis: 'normal', graded: false, order: 8 },
];

test('líneas plegadas, escapes y parámetros entrecomillados', () => {
  assert.deepEqual(unfold('A:1\r\n 2\r\n\tB\nC:3\r\n'), ['A:12B', 'C:3']);
  assert.equal(unescapeText('a\\, b\; c\\\\ d\\ne'), 'a, b; c\\ d\nne'.replace('\nne', '\ne'));
  const p = parseProperty('DTSTART;TZID="Europe/Madrid";VALUE=DATE-TIME:20260301T090000');
  assert.deepEqual([p.name, p.params.get('TZID'), p.value], ['DTSTART', 'Europe/Madrid', '20260301T090000']);
  assert.equal(parseProperty('sin dos puntos'), null);
  assert.equal(parseProperty('X-ALGO;P="a:b":valor').params.get('P'), 'a:b');
});

test('evento básico con fin, lugar, notas plegadas y escapes', () => {
  const r = parse(cal(vevent('UID:abc@example.com', 'SUMMARY:Reunión\\, equipo', 'DTSTART:20260301T090000', 'DTEND:20260301T103000', 'LOCATION:Sala 1\; planta 2', 'DESCRIPTION:Línea uno\\nlínea dos que es larg', ' a y se pliega')));
  assert.equal(r.ok, true);
  const [e] = r.events;
  assert.deepEqual([e.title, e.date, e.time, e.endTime, e.endDate, e.place], ['Reunión, equipo', '2026-03-01', '09:00', '10:30', null, 'Sala 1; planta 2']);
  assert.equal(e.notes, 'Línea uno\nlínea dos que es larga y se pliega');
});

test('día completo y varios días (DTEND exclusivo)', () => {
  const r = parse(cal(
    vevent('UID:a', 'SUMMARY:Un día', 'DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260311'),
    vevent('UID:b', 'SUMMARY:Viaje', 'DTSTART;VALUE=DATE:20261218', 'DTEND;VALUE=DATE:20261221'),
    vevent('UID:c', 'SUMMARY:Sin fin', 'DTSTART;VALUE=DATE:20260401'),
  ));
  assert.deepEqual(r.events.map((e) => [e.date, e.endDate, e.time]), [['2026-03-10', null, null], ['2026-12-18', '2026-12-20', null], ['2026-04-01', null, null]]);
});

test('con hora: termina otro día (nocturno), DURATION y fin a medianoche', () => {
  const r = parse(cal(
    vevent('UID:n', 'SUMMARY:Noche', 'DTSTART:20260610T220000', 'DTEND:20260611T010000'),
    vevent('UID:d', 'SUMMARY:Dur', 'DTSTART:20260610T100000', 'DURATION:PT1H30M'),
    vevent('UID:m', 'SUMMARY:Medianoche', 'DTSTART:20260610T220000', 'DTEND:20260611T000000'),
  ));
  assert.deepEqual(r.events.map((e) => [e.date, e.time, e.endDate, e.endTime]), [
    ['2026-06-10', '22:00', '2026-06-11', '01:00'],
    ['2026-06-10', '10:00', null, '11:30'],
    ['2026-06-10', '22:00', null, null],
  ]);
});

test('zonas: UTC y TZID IANA se pasan a la hora local; flotante se deja; zona desconocida se avisa', () => {
  const r = parse(cal(
    vevent('UID:u', 'SUMMARY:UTC', 'DTSTART:20260701T080000Z'),
    vevent('UID:t', 'SUMMARY:NY', 'DTSTART;TZID=America/New_York:20260701T080000'),
    vevent('UID:f', 'SUMMARY:Flotante', 'DTSTART:20260701T080000'),
    vevent('UID:x', 'SUMMARY:Rara', 'DTSTART;TZID=Mars/Olympus:20260701T080000'),
  ));
  assert.deepEqual(r.events.map((e) => e.time), ['10:00', '14:00', '08:00', '08:00']);
  assert.equal(r.notes.converted, 2);
  assert.equal(r.notes.unknownZone, 1);
});

test('VTIMEZONE del fichero: horario de verano por regla anual', () => {
  const vtz = [
    'BEGIN:VTIMEZONE', 'TZID:Mi Zona',
    'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:19700329T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'END:VTIMEZONE',
  ];
  const r = parse(cal(...vtz,
    vevent('UID:w', 'SUMMARY:Invierno', 'DTSTART;TZID=Mi Zona:20260115T090000'),
    vevent('UID:s', 'SUMMARY:Verano', 'DTSTART;TZID=Mi Zona:20260715T090000')), { toLocal: toLocal('UTC') });
  assert.deepEqual(r.events.map((e) => e.time), ['08:00', '07:00']);
});

test('RRULE: semanal, mensual con COUNT, anual con UNTIL; EXDATE → saltadas', () => {
  const r = parse(cal(
    vevent('UID:w', 'SUMMARY:Semanal', 'DTSTART:20260302T090000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20260601T000000Z', 'EXDATE:20260316T090000'),
    vevent('UID:m', 'SUMMARY:Mensual', 'DTSTART;VALUE=DATE:20260131', 'RRULE:FREQ=MONTHLY;COUNT=4'),
    vevent('UID:y', 'SUMMARY:Anual', 'DTSTART;VALUE=DATE:20260504', 'RRULE:FREQ=YEARLY'),
  ));
  const [w, m, y] = r.events;
  assert.deepEqual(w.repeat, { freq: 'weekly', every: 2, until: '2026-06-01' });
  assert.deepEqual(w.exceptions, [{ date: '2026-03-16', kind: 'cancel' }]);
  assert.deepEqual(m.repeat, { freq: 'monthly', every: 1, until: '2026-04-30' });
  assert.deepEqual(y.repeat, { freq: 'yearly', every: 1, until: null });
});

test('RRULE: varios días a la semana, diaria finita, y reglas no admitidas (solo la primera vez + aviso)', () => {
  const r = parse(cal(
    vevent('UID:mw', 'SUMMARY:LuMiVi', 'DTSTART:20260302T090000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR'),
    vevent('UID:d', 'SUMMARY:Diaria', 'DTSTART;VALUE=DATE:20260302', 'RRULE:FREQ=DAILY;COUNT=3'),
    vevent('UID:raro', 'SUMMARY:Raro', 'DTSTART;VALUE=DATE:20260302', 'RRULE:FREQ=MONTHLY;BYDAY=2TU'),
  ));
  const mw = r.events.filter((e) => e.uid.startsWith('mw'));
  assert.deepEqual(mw.map((e) => [e.date, e.repeat.freq]).sort(), [['2026-03-02', 'weekly'], ['2026-03-04', 'weekly'], ['2026-03-06', 'weekly']]);
  assert.deepEqual(r.events.filter((e) => e.uid.startsWith('d#')).map((e) => e.date), ['2026-03-02', '2026-03-03', '2026-03-04']);
  assert.equal(r.events.find((e) => e.uid === 'raro').repeat, null);
  assert.equal(r.notes.unsupportedRepeat, 1);
});

test('RECURRENCE-ID: una ocurrencia movida pasa a ser excepción del evento recurrente', () => {
  const r = parse(cal(
    vevent('UID:w', 'SUMMARY:Semanal', 'DTSTART:20260302T090000', 'RRULE:FREQ=WEEKLY'),
    vevent('UID:w', 'SUMMARY:Semanal', 'RECURRENCE-ID:20260309T090000', 'DTSTART:20260310T110000', 'DTEND:20260310T120000'),
  ));
  assert.equal(r.events.length, 1);
  assert.deepEqual(r.events[0].exceptions, [{ date: '2026-03-09', kind: 'move', toDate: '2026-03-10', start: '11:00', end: '12:00', room: '' }]);
});

test('canceladas se cuentan; sin fecha o sin título son inválidas; estructura rota o vacía se rechaza', () => {
  const r = parse(cal(
    vevent('UID:1', 'SUMMARY:Cancelada', 'DTSTART:20260301T090000', 'STATUS:CANCELLED'),
    vevent('UID:2', 'SUMMARY:Sin fecha'),
    vevent('UID:3', 'DTSTART:20260301T090000'),
    vevent('UID:4', 'SUMMARY:Bien', 'DTSTART:20260301T090000'),
  ));
  assert.deepEqual([r.events.length, r.skipped.cancelled, r.skipped.invalid.length], [1, 1, 2]);
  assert.equal(parse('').ok, false);
  assert.equal(parse('hola').ok, false);
  assert.equal(parse('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR\r\n').ok, false);
});

test('límites: tamaño, número de eventos, textos largos recortados; nada se interpreta', () => {
  assert.equal(parse(cal(vevent('UID:a', 'SUMMARY:x', 'DTSTART:20260301T090000')), { maxBytes: 20 }).error, 'El archivo es demasiado grande.');
  assert.equal(parse(cal(vevent('UID:a', 'SUMMARY:x', 'DTSTART:20260301T090000'), vevent('UID:b', 'SUMMARY:y', 'DTSTART:20260301T090000')), { maxEvents: 1 }).error, 'Demasiados eventos.');
  const long = parse(cal(vevent('UID:a', `SUMMARY:${'t'.repeat(300)}`, 'DTSTART:20260301T090000', `DESCRIPTION:${'n'.repeat(900)}`)));
  assert.deepEqual([long.events[0].title.length, long.events[0].notes.length, long.notes.truncated], [120, 500, 2]);
  // Contenido hostil: se queda como texto; adjuntos, URL y alarmas con otra acción se ignoran.
  const hostile = parse(cal(vevent('UID:h', 'SUMMARY:<img src=x onerror=alert(1)>', 'DTSTART:20260301T090000', 'ATTACH:https://evil.example/a.exe', 'URL:javascript:alert(1)', 'BEGIN:VALARM', 'ACTION:PROCEDURE', 'ATTACH:file:///bin/sh', 'END:VALARM', '__proto__:x', 'X-A:\u0000\u0007')));
  assert.equal(hostile.events[0].title, '<img src=x onerror=alert(1)>');
  assert.equal(Object.keys(hostile.events[0]).includes('attach'), false);
  assert.equal({}.polluted, undefined);
});

// ---------- Plan de importación ----------

test('plan: duplicados por UID (incluidos los de la propia exportación), categorías y recuento', () => {
  const exported = buildICS([{ id: 'e-1', title: 'Parcial', categoryId: 'cat-exam', date: '2026-05-01', endDate: null, time: null, endTime: null, repeat: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [] }], { categories }, { stamp: '20260101T000000Z' });
  const parsed = parse(exported.replace('END:VCALENDAR', `${vevent('UID:ajeno-1', 'SUMMARY:Cumple', 'DTSTART;VALUE=DATE:20260601', 'CATEGORIES:Fiesta')}\r\n${vevent('UID:ajeno-1', 'SUMMARY:Repetido', 'DTSTART;VALUE=DATE:20260602')}\r\nEND:VCALENDAR`));
  const existing = [{ id: 'e-1', title: 'Parcial' }];
  const plan = planImport(parsed, { existingEvents: existing, categories });
  assert.deepEqual([plan.counts.total, plan.counts.toImport, plan.counts.duplicates], [3, 1, 2]);
  assert.deepEqual(plan.items[0].event.categoryId, 'cat-other');
  assert.deepEqual(plan.mapping.map((m) => [m.name, m.target, m.matched]).sort(), [['', 'cat-other', false], ['Examen', 'cat-exam', true], ['Fiesta', 'cat-other', false]].sort());
  const overridden = planImport(parsed, { existingEvents: existing, categories, categoryOverrides: { Fiesta: 'cat-exam' } });
  assert.equal(overridden.items[0].event.categoryId, 'cat-exam');
  assert.equal(eventIdFor({ uid: 'e-1@panel-personal' }), 'e-1');
  assert.match(eventIdFor({ uid: 'otro@x.com' }), /^i-[a-z0-9]+$/);
  assert.equal(eventIdFor({ uid: 'otro@x.com' }), eventIdFor({ uid: 'otro@x.com' }));
});

test('ida y vuelta: lo que exporta la app se importa igual (con recurrencia, excepciones y varios días)', () => {
  const events = [
    { id: 'w', title: 'Clase extra', categoryId: 'cat-exam', date: '2026-03-02', endDate: null, time: '09:00', endTime: '10:00', repeat: { freq: 'weekly', every: 1, until: '2026-06-01' }, place: 'Aula 3', notes: 'n', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [] },
    { id: 't', title: 'Viaje', categoryId: 'cat-other', date: '2026-12-18', endDate: '2026-12-20', time: null, endTime: null, repeat: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [] },
  ];
  const exceptions = [{ id: 'x', eventId: 'w', date: '2026-03-09', kind: 'cancel' }];
  const ics = buildICS(events, { categories, exceptions }, { stamp: '20260101T000000Z' });
  const plan = planImport(parse(ics, { toLocal: (ms) => ({ date: new Date(ms).toISOString().slice(0, 10), time: new Date(ms).toISOString().slice(11, 16) }) }), { categories });
  const byId = new Map(plan.items.map((i) => [i.event.id, i]));
  assert.deepEqual(byId.get('w').event.repeat, { freq: 'weekly', every: 1, until: '2026-06-01' });
  assert.deepEqual([byId.get('w').event.time, byId.get('w').event.endTime, byId.get('w').event.place, byId.get('w').event.title], ['09:00', '10:00', 'Aula 3', 'Clase extra']);
  assert.deepEqual(byId.get('w').exceptions.map((x) => [x.eventId, x.date, x.kind]), [['w', '2026-03-09', 'cancel']]);
  assert.deepEqual([byId.get('t').event.date, byId.get('t').event.endDate], ['2026-12-18', '2026-12-20']);
});
