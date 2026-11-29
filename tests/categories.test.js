import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categoryMap, categoryOf, categoryUsage, defaultCategories, gradedEvents, nextCategoryOrder, reassignCategory, sortCategories,
} from '../js/lib/categories.js';
import { CATEGORY_ICONS, DEFAULT_CATEGORIES, FALLBACK_CATEGORY } from '../js/lib/constants.js';
import { normalizeCategory, validateCategory, validateEvent, validateActivity, normalizeEvent } from '../js/lib/model.js';
import { subjectGrade } from '../js/lib/grades.js';

const cats = defaultCategories();
const fresh = () => defaultCategories();
const ev = (id, categoryId, subjectId, extra = {}) => ({ id, categoryId, subjectId, title: id, date: '2026-12-01', weight: 10, grade: 8, status: 'done', ...extra });

test('defaults: 8 categorías, iconos del conjunto fijo, colores 1-12, copia independiente', () => {
  assert.equal(cats.length, 8);
  assert.equal(CATEGORY_ICONS.length, 24);
  for (const c of cats) {
    assert.ok(CATEGORY_ICONS.includes(c.icon), c.icon);
    assert.ok(c.color >= 1 && c.color <= 12);
    assert.deepEqual(validateCategory(c), []);
  }
  const copy = fresh();
  copy[0].name = 'cambiado';
  assert.notEqual(DEFAULT_CATEGORIES[0].name, 'cambiado');
  assert.equal(fresh()[0].name, 'Examen');
});

test('validación de categoría: nombre, icono, color, énfasis y nota', () => {
  const ok = { id: 'c', name: 'Gimnasio extra', icon: 'cat-musica', color: 12, emphasis: 'normal', graded: false, order: 3 };
  assert.deepEqual(validateCategory(ok), []);
  assert.ok(validateCategory({ ...ok, name: '  ' }).length);
  assert.ok(validateCategory({ ...ok, name: 'x'.repeat(41) }).length);
  assert.ok(validateCategory({ ...ok, icon: 'cat-inexistente' }).length);
  assert.ok(validateCategory({ ...ok, color: 0 }).length);
  assert.ok(validateCategory({ ...ok, color: 13 }).length);
  assert.ok(validateCategory({ ...ok, emphasis: 'mega' }).length);
  assert.ok(validateCategory({ ...ok, graded: 'si' }).length);
  assert.equal(normalizeCategory({ id: 'c', name: '  Trim  ' }).name, 'Trim');
});

test('orden: por order y después por nombre; nextCategoryOrder siempre al final', () => {
  const list = [{ id: 'b', name: 'B', order: 2 }, { id: 'a', name: 'A', order: 2 }, { id: 'c', name: 'C', order: 1 }];
  assert.deepEqual(sortCategories(list).map((c) => c.id), ['c', 'a', 'b']);
  assert.equal(nextCategoryOrder(list), 3);
  assert.equal(nextCategoryOrder([]), 1);
});

test('categoría inexistente: se usa la genérica sin romper', () => {
  const map = categoryMap(cats);
  assert.equal(categoryOf(map, 'cat-exam').name, 'Examen');
  assert.equal(categoryOf(map, 'borrada'), FALLBACK_CATEGORY);
});

test('uso y reasignación: solo se mueve lo que usa la categoría', () => {
  const events = [ev('e1', 'cat-exam', 's'), ev('e2', 'cat-work', 's'), ev('e3', 'cat-exam', null)];
  const activities = [{ id: 'a1', categoryId: 'cat-exam' }, { id: 'a2', categoryId: 'cat-other' }];
  assert.deepEqual(categoryUsage('cat-exam', { events, activities }), { events: 2, activities: 1, total: 3 });
  assert.deepEqual(categoryUsage('cat-medical', { events, activities }), { events: 0, activities: 0, total: 0 });
  const moved = reassignCategory('cat-exam', 'cat-other', { events, activities });
  assert.deepEqual(moved.events.map((e) => [e.id, e.categoryId]), [['e1', 'cat-other'], ['e3', 'cat-other']]);
  assert.deepEqual(moved.activities.map((a) => [a.id, a.categoryId]), [['a1', 'cat-other']]);
  assert.equal(events[0].categoryId, 'cat-exam', 'no muta');
});

test('calculadora: solo eventos de categorías con nota y con asignatura', () => {
  const events = [
    ev('graded', 'cat-exam', 's1'),
    ev('graded2', 'cat-delivery', 's1'),
    ev('ungraded', 'cat-medical', 's1'),
    ev('nosubject', 'cat-exam', null),
    ev('orphan', 'cat-borrada', 's1'),
  ];
  assert.deepEqual(gradedEvents(events, cats).map((e) => e.id), ['graded', 'graded2']);
  const custom = [...cats, { id: 'cat-lab', name: 'Laboratorio', icon: 'cat-codigo', color: 9, emphasis: 'normal', graded: true, order: 9 }];
  assert.ok(gradedEvents([ev('lab', 'cat-lab', 's1')], custom).length === 1);
  assert.deepEqual(gradedEvents([], cats), []);
  // la lógica de notas sigue siendo pura sobre la lista que reciba
  assert.equal(Array.isArray(subjectGrade(gradedEvents(events, cats)).targets), true);
});

test('evento: asignatura opcional, categoría obligatoria, fin posterior al inicio', () => {
  const base = normalizeEvent({ id: 'e', title: 'Dentista', categoryId: 'cat-medical', date: '2026-12-01', status: 'pending' });
  assert.deepEqual(validateEvent(base), []);
  assert.equal(base.subjectId, null);
  assert.equal(base.status, 'pending');
  assert.ok(validateEvent({ ...base, categoryId: '' }).length);
  assert.ok(validateEvent({ ...base, time: '10:00', endTime: '09:00' }).length);
  assert.ok(validateEvent({ ...base, endTime: '09:00' }).length, 'hora de fin sin hora de inicio');
  assert.deepEqual(validateEvent({ ...base, time: '10:00', endTime: '11:30', status: 'progress' }), []);
  assert.ok(validateEvent({ ...base, status: 'raro' }).length);
});

test('actividad recurrente: título, categoría, días y horas válidos', () => {
  const ok = { id: 'a', title: 'Coche', categoryId: 'cat-driving', weekdays: [2, 4], start: '18:00', end: '19:00', room: '' };
  assert.deepEqual(validateActivity(ok), []);
  assert.ok(validateActivity({ ...ok, weekdays: [] }).length);
  assert.ok(validateActivity({ ...ok, weekdays: [0] }).length);
  assert.ok(validateActivity({ ...ok, end: '17:00' }).length);
  assert.ok(validateActivity({ ...ok, title: '' }).length);
});
