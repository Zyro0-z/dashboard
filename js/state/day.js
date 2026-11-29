// Compone el día (clases y actividades con excepciones + gym + eventos) a partir del contexto del store.

import { buildDayTimeline } from '../lib/timeline.js';
import { gymForDate } from '../lib/gym.js';
import { resolveDay } from '../lib/schedule.js';
import { eventViewsOn } from '../lib/events.js';

/** @returns {{holiday: object|null, items: object[]}} */
export function buildDay(date, ctx, nowObj) {
  const resolved = resolveDay(date, { blocks: ctx.blocks, activities: ctx.activities, exceptions: ctx.exceptions });
  const items = buildDayTimeline({
    date,
    now: nowObj,
    classes: resolved.classes,
    activities: resolved.activities,
    gym: gymForDate(date, ctx.gymRoutine, ctx.gymDone),
    events: eventViewsOn(date, ctx.events, ctx.exceptions),
  });
  return { holiday: resolved.holiday, items };
}
