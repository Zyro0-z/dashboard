// Resolución del horario: dado un día, devuelve las clases efectivas con su estado.
// Estados de clase: 'normal' | 'cancelled' | 'moved' | 'holiday'.

import { isoWeekday } from './dates.js';

/**
 * @param {string} date 'YYYY-MM-DD'
 * @param {{blocks: object[], exceptions: object[]}} data  (bloques ya filtrados por cuatrimestre)
 * @returns {{date, weekday, holiday: object|null, classes: object[]}}
 */
export function resolveDay(date, { blocks = [], exceptions = [] } = {}) {
  const weekday = isoWeekday(date);
  const dayExceptions = exceptions.filter((e) => e.date === date);
  const holiday = dayExceptions.find((e) => e.kind === 'holiday') ?? null;

  const classes = blocks
    .filter((b) => b.weekday === weekday)
    .map((block) => {
      const item = {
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
      };

      if (holiday) {
        item.state = 'holiday';
        item.exceptionId = holiday.id;
        return item;
      }

      const own = dayExceptions.filter((e) => e.blockId === block.id);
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
        item.original = { start: block.start, end: block.end, room: block.room ?? '' };
        if (move.start) item.start = move.start;
        if (move.end) item.end = move.end;
        if (move.room) item.room = move.room;
      }
      return item;
    });

  classes.sort(
    (a, b) =>
      a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || String(a.subjectId).localeCompare(String(b.subjectId)),
  );

  return { date, weekday, holiday, classes };
}

/** ¿La clase cuenta como actividad real ese día? (no cancelada ni festivo) */
export function isActiveClass(c) {
  return c.state === 'normal' || c.state === 'moved';
}

/** Filtra elementos con `subjectId` a los de un cuatrimestre. */
export function filterByTerm(items, subjects, term) {
  const ids = new Set(subjects.filter((s) => s.term === term).map((s) => s.id));
  return items.filter((i) => ids.has(i.subjectId));
}
