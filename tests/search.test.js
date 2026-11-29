// CC-041: búsqueda global.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, marksOf, searchAll } from '../js/lib/search.js';

const subjects = [
  { id: 's1', name: 'Cálculo Diferencial', code: 'CAL', teacher: 'Pérez', notes: '', color: 1, term: 'Q1' },
  { id: 's2', name: 'Física', code: 'FIS', teacher: 'Gómez', notes: 'laboratorio', color: 2, term: 'Q2' },
];
const blocks = [{ id: 'b1', subjectId: 's1', weekday: 2, start: '09:00', end: '10:00', room: 'Aula 12', type: 'theory' }];
const activities = [{ id: 'a1', title: 'Inglés', categoryId: 'cat-personal', weekdays: [4], start: '17:00', end: '18:00', room: 'Academia' }];
const categories = [{ id: 'cat-exam', name: 'Examen' }, { id: 'cat-personal', name: 'Personal' }];
const ev = (id, title, extra = {}) => ({ id, title, categoryId: 'cat-exam', date: '2026-12-10', place: '', notes: '', checklist: [], subjectId: null, ...extra });
const data = {
  subjects, blocks, activities, categories,
  events: [
    ev('e1', 'Examen parcial de cálculo', { subjectId: 's1', date: '2026-12-10' }),
    ev('e2', 'Cita médica', { categoryId: 'cat-personal', place: 'Centro de salud', date: '2026-12-01' }),
    ev('e3', 'Entrega práctica', { notes: 'subir al campus', checklist: [{ id: 'c', text: 'Revisar memoria', done: false }], date: null }),
    ev('e4', 'Calculadora nueva', { date: '2025-01-01' }),
  ],
};

test('fold: sin acentos ni mayúsculas y misma longitud', () => {
  assert.equal(fold('CÁLCULO Ñandú'), 'calculo nandu');
  assert.equal(fold('Cálculo').length, 'Cálculo'.length);
});

test('sin acentos y por palabras (todas deben aparecer): título, lugar, notas, subtareas, categoría y asignatura', () => {
  const ids = (q) => searchAll(q, data).map((r) => r.id);
  assert.deepEqual(ids('calculo').sort(), ['b1', 'e1', 's1']);
  assert.deepEqual(ids('parcial calculo'), ['e1']);
  assert.deepEqual(ids('centro salud'), ['e2']);
  assert.deepEqual(ids('campus'), ['e3'], 'notas');
  assert.deepEqual(ids('memoria'), ['e3'], 'subtareas');
  assert.ok(ids('examen').includes('e1'), 'categoría');
  assert.deepEqual(ids('perez').sort(), ['b1', 's1'], 'profesor');
  assert.deepEqual(ids('aula 12'), ['b1'], 'aula de una clase');
  assert.deepEqual(ids('martes'), ['b1'], 'día de la semana de una clase');
  assert.deepEqual(ids('academia'), ['a1']);
  assert.deepEqual(ids('lab'), ['s2'], 'notas de la asignatura');
});

test('consultas demasiado cortas o sin resultados dan lista vacía', () => {
  assert.deepEqual(searchAll('', data), []);
  assert.deepEqual(searchAll('a', data), []);
  assert.deepEqual(searchAll('zzzz', data), []);
});

test('orden: el título que empieza por la palabra antes que el que solo la contiene; a igualdad, lo próximo primero', () => {
  const r = searchAll('calcul', data, { today: '2026-11-29' });
  const eventsOnly = r.filter((x) => x.kind === 'event').map((x) => x.id);
  assert.deepEqual(eventsOnly, ['e4', 'e1'], '«Calculadora» empieza por calcul; «Examen parcial de cálculo» solo lo contiene');
  const same = searchAll('cita', { ...data, events: [ev('x1', 'Cita lejana', { date: '2028-01-01' }), ev('x2', 'Cita cercana', { date: '2026-12-02' })] }, { today: '2026-11-29' });
  assert.deepEqual(same.map((x) => x.id), ['x2', 'x1']);
});

test('marcas para resaltar sobre el título original (con acentos)', () => {
  assert.deepEqual(marksOf('Examen parcial de cálculo', ['calculo']), [[18, 25]]);
  assert.deepEqual(marksOf('aaa', ['a']), [[0, 3]], 'tramos contiguos se funden');
  const [first] = searchAll('parcial', data);
  assert.deepEqual(first.marks, [[7, 14]]);
});

test('límite de resultados y entradas huérfanas (clase sin asignatura) ignoradas', () => {
  const many = Array.from({ length: 100 }, (_, i) => ev(`m${i}`, `Tarea ${i}`));
  assert.equal(searchAll('tarea', { ...data, events: many }).length, 40);
  assert.equal(searchAll('tarea', { ...data, events: many }, { limit: 5 }).length, 5);
  assert.deepEqual(searchAll('aula', { ...data, subjects: [] }).filter((r) => r.kind === 'class'), []);
});
