// Compone el día (clases con excepciones + gym + hitos) a partir del contexto del store.

import { buildDayTimeline } from '../lib/timeline.js';
import { gymForDate } from '../lib/gym.js';
import { resolveDay } from '../lib/schedule.js';

/** @returns {{holiday: object|null, items: object[]}} */
export function buildDay(date, ctx, nowObj) {
  const resolved = resolveDay(date, { blocks: ctx.blocks, exceptions: ctx.exceptions });
  const items = buildDayTimeline({
    date,
    now: nowObj,
    classes: resolved.classes,
    gym: gymForDate(date, ctx.gymRoutine, ctx.gymDone),
    milestones: ctx.milestones.filter((m) => m.date === date),
  });
  return { holiday: resolved.holiday, items };
}
