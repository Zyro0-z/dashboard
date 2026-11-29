// Resumen de «Hoy» (AG-034): mini-KPIs y semana de gimnasio. Lógica pura.

import { categoryOf } from './categories.js';
import { sortRadar } from './urgency.js';

/** Eventos de la agenda de hoy: total y hechos (clases y actividades no cuentan; son el horario, no tareas). */
export function todayEventCounts(items) {
  const events = items.filter((item) => item.kind === 'event');
  return { total: events.length, done: events.filter((item) => item.ref.status === 'done').length };
}

/**
 * Próximo evento importante: el evento pendiente más cercano (que no haya vencido) cuya categoría tiene prioridad alta.
 * `instances` son eventos ya expandidos (los recurrentes, solo su próxima ocurrencia).
 * @returns {{event:object, text:string, minutes:number, urgency:string}|null}
 */
export function nextImportant(instances, categoriesById, now) {
  const important = instances.filter((event) => categoryOf(categoriesById, event.categoryId).emphasis === 'high');
  const row = sortRadar(important, now).find((r) => r.urgency !== 'overdue' && r.urgency !== 'done');
  return row ? { event: row.event, text: row.text, minutes: row.minutes, urgency: row.urgency } : null;
}

/** Estado de cada día de la semana de gimnasio: rest | done | pending (hoy o futuro) | missed. */
export function gymDayState(day) {
  if (!day.planned) return 'rest';
  if (day.done) return 'done';
  return day.future || day.today ? 'pending' : 'missed';
}
