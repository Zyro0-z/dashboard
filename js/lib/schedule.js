// Resolución del horario: dado un día, devuelve las clases efectivas con su estado.
// Estados de clase: 'normal' | 'cancelled' | 'moved' | 'holiday'.

import { isoWeekday } from './dates.js';

/** Aplica festivo / cancelación / cambio a un elemento recurrente (clase o actividad). */
function applyExceptions(item, own, holiday, original) {
  if (holiday) {
    item.state = 'holiday';
    item.exceptionId = holiday.id;
    return item;
  }
  const cancel = own.find((e) => e.kind === 'cancel');
  if (cancel) {
    item.state = 'cancelled';
    item.exceptionId = cancel.id;
    return item;
  }
  const move = own.find((e) => e.kind === 'move');
  if (move) {
    item.state = 'moved';
    item.exceptionId = move.id;
    item.original = original;
    if (move.start) item.start = move.start;
    if (move.end) item.end = move.end;
    if (move.room) item.room = move.room;
  }
  return item;
}

/**
 * @param {string} date 'YYYY-MM-DD'
 * @param {{blocks: object[], activities?: object[], exceptions: object[]}} data  (clases ya filtradas por cuatrimestre)
 * @returns {{date, weekday, holiday: object|null, classes: object[], activities: object[]}}
 */
export function resolveDay(date, { blocks = [], activities = [], exceptions = [] } = {}) {
  const weekday = isoWeekday(date);
  const dayExceptions = exceptions.filter((e) => e.date === date);
  const holiday = dayExceptions.find((e) => e.kind === 'holiday') ?? null;

  const classes = blocks
    .filter((b) => b.weekday === weekday)
    .map((block) =>
      applyExceptions(
        {
          kind: 'class',
          blockId: block.id,
          subjectId: block.subjectId,
          type: block.type,
          start: block.start,
          end: block.end,
          room: block.room ?? '',
          state: 'normal',
          exceptionId: null,
          original: null,
        },
        dayExceptions.filter((e) => e.blockId === block.id),
        holiday,
        { start: block.start, end: block.end, room: block.room ?? '' },
      ),
    );

  classes.sort(
    (a, b) =>
      a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || String(a.subjectId).localeCompare(String(b.subjectId)),
  );

  const recurring = activities
    .filter((a) => a.weekdays.includes(weekday))
    .map((activity) =>
      applyExceptions(
        {
          kind: 'activity',
          activityId: activity.id,
          categoryId: activity.categoryId,
          title: activity.title,
          start: activity.start,
          end: activity.end,
          room: activity.room ?? '',
          state: 'normal',
          exceptionId: null,
          original: null,
        },
        dayExceptions.filter((e) => e.activityId === activity.id),
        holiday,
        { start: activity.start, end: activity.end, room: activity.room ?? '' },
      ),
    );

  recurring.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title));

  return { date, weekday, holiday, classes, activities: recurring };
}

/** ¿La clase o actividad cuenta ese día? (no cancelada ni festivo) */
export function isActiveClass(c) {
  return c.state === 'normal' || c.state === 'moved';
}

/** Filtra elementos con `subjectId` a los de un cuatrimestre. */
export function filterByTerm(items, subjects, term) {
  const ids = new Set(subjects.filter((s) => s.term === term).map((s) => s.id));
  return items.filter((i) => ids.has(i.subjectId));
}

/** Eventos de un cuatrimestre: los que llevan asignatura, solo si es de ese cuatrimestre; los demás, siempre. */
export function filterEventsByTerm(events, subjects, term) {
  const termIds = new Set(subjects.filter((s) => s.term === term).map((s) => s.id));
  const known = new Set(subjects.map((s) => s.id));
  return events.filter((e) => !e.subjectId || termIds.has(e.subjectId) || !known.has(e.subjectId));
}
