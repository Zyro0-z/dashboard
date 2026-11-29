// Crecimiento de data.json (CC-021/CC-020): con uso intenso, 2 años deben caber con holgura bajo el límite de 1 MB
// de la Contents API; si el modelo engorda, este test avisa antes de que la sincronización se pare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, serializeDoc, tombstone } from '../js/lib/merge.js';
import { defaultCategoryRecords } from '../js/lib/migrate.js';
import { addDays } from '../js/lib/dates.js';

const T0 = 1_800_000_000_000;
const CATS = ['cat-exam', 'cat-delivery', 'cat-work', 'cat-defense', 'cat-medical', 'cat-driving', 'cat-personal', 'cat-other'];
const LIMIT = 1_000_000;

function build(days, perDay = 0.9) {
  const d = emptyDoc();
  d.categories = defaultCategoryRecords();
  for (let i = 1; i <= 16; i++) d.subjects.push({ id: `s-${i}-abcdef12`, name: `Asignatura número ${i}`, code: `A${i}`, color: (i % 8) + 1, teacher: 'Profesor Apellido', notes: '', term: i % 2 ? 'Q1' : 'Q2', updatedAt: T0 });
  for (let i = 0; i < 60; i++) d.blocks.push({ id: `b-${i}-abcdef12`, subjectId: d.subjects[i % 16].id, weekday: (i % 5) + 1, start: '09:00', end: '11:00', room: 'Aula 4.02', type: 'theory', updatedAt: T0 });
  for (let i = 0; i < days * perDay; i++) {
    d.events.push({
      id: `e-${i}-abcdef12`, title: `Evento de ejemplo número ${i} con título realista`, categoryId: CATS[i % 8], date: addDays('2026-09-01', Math.floor(i / perDay)),
      time: i % 3 ? '10:00' : null, endTime: null, place: 'Facultad', notes: i % 4 ? '' : 'Notas de ejemplo con algo de texto para simular uso real del campo.',
      status: i % 5 ? 'done' : 'pending', subjectId: i % 2 ? d.subjects[i % 16].id : null, weight: i % 2 ? 20 : 0, grade: i % 7 === 0 ? 7.5 : null,
      checklist: i % 6 ? [] : [{ id: `c-${i}-aa`, text: 'Revisar apuntes', done: true }, { id: `c-${i}-bb`, text: 'Entregar', done: false }], updatedAt: T0 + i * 1000,
    });
  }
  for (let i = 0; i < (days * 4) / 7; i++) d.gymLog.push({ date: addDays('2026-09-01', Math.floor((i * 7) / 4)), done: true, updatedAt: T0 + i });
  for (let i = 0; i < 90 * perDay * 0.15; i++) {
    d.events.push(tombstone({ id: `e-del-${i}-abcdef12`, title: 'borrado', categoryId: 'cat-other', date: '2026-10-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt: T0 }, T0 + i));
  }
  return d;
}

test('2 años de uso intenso ocupan menos de la mitad del límite y el base64 del PUT también cabe', () => {
  const bytes = serializeDoc(build(730)).length;
  assert.ok(bytes < LIMIT / 2, `${bytes} bytes`);
  assert.ok(Math.ceil((bytes * 4) / 3) < LIMIT, 'el contenido en base64 del PUT');
});

test('el crecimiento es lineal y alcanzar 1 MB llevaría más de 4 años de uso intenso', () => {
  const oneYear = serializeDoc(build(365)).length;
  const fourYears = serializeDoc(build(1460)).length;
  const perDay = (fourYears - oneYear) / (1460 - 365);
  assert.ok(perDay < 700, `${Math.round(perDay)} bytes/día`);
  assert.ok(LIMIT / perDay / 365 > 4, 'años hasta el límite');
});
