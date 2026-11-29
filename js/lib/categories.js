// Categorías definidas por el usuario (lógica pura). Un evento o una actividad apunta a una por `categoryId`.

import { DEFAULT_CATEGORIES, FALLBACK_CATEGORY } from './constants.js';

/** Copia de las categorías por defecto (nunca se comparte el objeto de la constante). */
export function defaultCategories() {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

export const sortCategories = (list) =>
  [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id)));

export const nextCategoryOrder = (list) => list.reduce((max, c) => Math.max(max, c.order ?? 0), 0) + 1;

export function categoryMap(list) {
  return new Map(list.map((c) => [c.id, c]));
}

/** La categoría del id o, si ya no existe (p. ej. borrada en otro dispositivo), una genérica. */
export function categoryOf(map, id) {
  return map.get(id) ?? FALLBACK_CATEGORY;
}

/** Cuántos eventos y actividades usan la categoría. */
export function categoryUsage(categoryId, { events = [], activities = [] }) {
  const e = events.filter((x) => x.categoryId === categoryId).length;
  const a = activities.filter((x) => x.categoryId === categoryId).length;
  return { events: e, activities: a, total: e + a };
}

/** Registros que pasan de `fromId` a `toId` (los demás no se tocan). */
export function reassignCategory(fromId, toId, { events = [], activities = [] }) {
  const move = (x) => ({ ...x, categoryId: toId });
  return {
    events: events.filter((x) => x.categoryId === fromId).map(move),
    activities: activities.filter((x) => x.categoryId === fromId).map(move),
  };
}

/** Eventos que cuentan para la calculadora: categoría con nota y asignatura asignada. */
export function gradedEvents(events, categories) {
  const map = categoryMap(categories);
  return events.filter((e) => e.subjectId && map.get(e.categoryId)?.graded === true);
}
