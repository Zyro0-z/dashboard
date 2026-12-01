import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick } from '../js/lib/quickparse.js';

const today = '2026-11-30'; // lunes
const categories = [
  { id: 'exam', name: 'Examen', graded: true },
  { id: 'driving', name: 'Prácticas de coche', graded: false },
  { id: 'doctor', name: 'Médico', graded: false },
  { id: 'cat-work', name: 'Trabajo', graded: true },
  { id: 'cat-medical', name: 'Cita médica', graded: false },
];
const subjects = [{ id: 's1', name: 'Redes', code: 'RED' }];
const parse = (text) => parseQuick(text, { today, categories, subjects });

test('«práctica de coche mañana a la 1:30»: de 1 a 7 sin franja es por la tarde', () => {
  const r = parse('práctica de coche mañana a la 1:30');
  assert.deepEqual([r.title, r.date, r.time, r.categoryId], ['Práctica de coche', '2026-12-01', '13:30', 'driving']);
});

test('días: hoy, mañana, pasado mañana, día de la semana, «el 15», «5 de diciembre», dd/mm y «en N días»', () => {
  assert.equal(parse('x hoy').date, '2026-11-30');
  assert.equal(parse('x pasado mañana').date, '2026-12-02');
  assert.equal(parse('x el viernes').date, '2026-12-04');
  assert.equal(parse('x el lunes').date, '2026-12-07');
  assert.equal(parse('x el 15').date, '2026-12-15');
  assert.equal(parse('x el 5 de diciembre').date, '2026-12-05');
  assert.equal(parse('x el 5 de enero').date, '2027-01-05');
  assert.equal(parse('x 12/12').date, '2026-12-12');
  assert.equal(parse('x en 3 días').date, '2026-12-03');
  assert.equal(parse('x 31 de febrero').date, null);
});

test('horas: «a las 10», «17h30», «y media», «y cuarto», «menos cuarto», palabras, franjas y mediodía', () => {
  assert.equal(parse('x a las 10').time, '10:00');
  assert.equal(parse('x a las 17h30').time, '17:30');
  assert.equal(parse('x 17:30').time, '17:30');
  assert.equal(parse('x a las 5 y media').time, '17:30');
  assert.equal(parse('x a las 9 y cuarto').time, '09:15');
  assert.equal(parse('x a las 8 menos cuarto').time, '07:45');
  assert.equal(parse('x a la una y media').time, '13:30');
  assert.equal(parse('x a las 9 de la noche').time, '21:00');
  assert.equal(parse('x a las 9 de la mañana').time, '09:00');
  assert.equal(parse('x a las 3 de la madrugada').time, '03:00');
  assert.equal(parse('x mañana por la tarde a las 5').time, '17:00');
  assert.equal(parse('x a mediodía').time, '12:00');
});

test('rangos: «de 10 a 12» y «de 5 a 7»', () => {
  const a = parse('reunión de 10 a 12');
  assert.deepEqual([a.title, a.time, a.endTime], ['Reunión', '10:00', '12:00']);
  const b = parse('x de 5 a 7');
  assert.deepEqual([b.time, b.endTime], ['17:00', '19:00']);
});

test('«mañana por la mañana» no confunde el día con la franja', () => {
  const r = parse('mañana por la mañana a las 9 reunión');
  assert.deepEqual([r.title, r.date, r.time], ['Reunión', '2026-12-01', '09:00']);
});

test('categoría y asignatura por nombre; la asignatura solo si la categoría puntúa', () => {
  const r = parse('examen de redes el viernes a las 10');
  assert.deepEqual([r.title, r.categoryId, r.subjectId, r.date, r.time], ['Examen de redes', 'exam', 's1', '2026-12-04', '10:00']);
  assert.equal(parse('médico mañana').categoryId, 'doctor');
  assert.equal(parse('estudiar redes').subjectId, 's1');
});

test('sin nada reconocible: el texto entero es el título y no se entiende nada', () => {
  const r = parse('comprar pan');
  assert.deepEqual([r.title, r.date, r.time, r.categoryId, r.understood], ['Comprar pan', null, '', null, false]);
  assert.equal(parse('estudiar 3 de redes').title, 'Estudiar 3 de redes');
  assert.equal(parse('ir a 3 sitios').time, '');
  assert.equal(parse('').title, '');
});

test('los conectores sueltos no se quedan en el título', () => {
  assert.equal(parse('llamar a mamá a las 9 de la noche').title, 'Llamar a mamá');
  assert.equal(parse('el viernes cena con Ana').title, 'Cena con Ana');
});

test('categoría: «proyecto» es Trabajo, no Examen; una práctica de otra cosa no es «Prácticas de coche»', () => {
  assert.equal(parse('proyecto de herramientas').categoryId, 'cat-work');
  assert.equal(parse('práctica de laboratorio').categoryId, null);
  assert.equal(parse('dentista el viernes').categoryId, 'cat-medical');
  assert.equal(parse('comprar pan').categoryId, null);
});

test('relativos: números en letra, fin de semana, «por la mañana» suelto y «viernes 4»', () => {
  assert.equal(parse('examen dentro de dos semanas').date, '2026-12-14');
  assert.equal(parse('examen en tres días').date, '2026-12-03');
  assert.equal(parse('quedar el finde').date, '2026-12-05');
  const morning = parse('mañana por la mañana examen');
  assert.deepEqual([morning.title, morning.date], ['Examen', '2026-12-01']);
  assert.deepEqual([parse('entrega el viernes 4').title, parse('entrega el viernes 4').date], ['Entrega', '2026-12-04']);
  assert.equal(parse('examen el viernes 5').date, '2026-12-04');
  assert.equal(parse('examen el viernes 5').title, 'Examen 5');
});
