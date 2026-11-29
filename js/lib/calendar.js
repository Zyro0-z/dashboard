// Calendario mensual (lógica pura): rejilla de semanas y resumen por día.

import { eventViewsOn } from './events.js';
import { periodOn } from './periods.js';
import { daysInMonth, formatDate, isoWeekday, parseDate, addDays } from './dates.js';
import { gymForDate } from './gym.js';
import { isActiveClass, resolveDay } from './schedule.js';

/**
 * Semanas (lunes→domingo) que cubren el mes de `anyDateInMonth`.
 * @returns {{date:string, inMonth:boolean}[][]}
 */
export function monthGrid(anyDateInMonth) {
  const { y, m } = parseDate(anyDateInMonth);
  const first = formatDate({ y, m, d: 1 });
  const offset = isoWeekday(first) - 1;
  const total = Math.ceil((offset + daysInMonth(y, m)) / 7) * 7;
  const start = addDays(first, -offset);
  const weeks = [];
  for (let i = 0; i < total; i += 7) {
    const week = [];
    for (let j = 0; j < 7; j++) {
      const date = addDays(start, i + j);
      const p = parseDate(date);
      week.push({ date, inMonth: p.y === y && p.m === m });
    }
    weeks.push(week);
  }
  return weeks;
}

export function densityOf(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  return 3;
}

/**
 * Resumen de un día para la celda del calendario.
 * @returns {{count:number, density:number, markers:{kind:string, cat:string|null}[], holiday:boolean}}
 *   markers: uno por tipo (clase, actividad, gym) y uno por categoría de evento, en ese orden, hasta MAX_MARKERS.
 */
export const MAX_MARKERS = 5;

export function dayInfo(date, { blocks = [], activities = [], exceptions = [], events = [], categories = [], gymRoutine = [], gymDone = new Set(), examPeriods = [] } = {}) {
  const day = resolveDay(date, { blocks, activities, exceptions });
  const classes = day.classes.filter(isActiveClass);
  const recurring = day.activities.filter(isActiveClass);
  const gym = gymForDate(date, gymRoutine, gymDone);
  const dayEvents = eventViewsOn(date, events, exceptions);

  const markers = [];
  if (classes.length) markers.push({ kind: 'class', cat: null });
  if (recurring.length) markers.push({ kind: 'activity', cat: recurring[0].categoryId });
  if (gym) markers.push({ kind: 'gym', cat: null });
  const order = new Map(categories.map((c, i) => [c.id, i]));
  const cats = [...new Set(dayEvents.map((m) => m.categoryId))].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
  for (const cat of cats) markers.push({ kind: 'event', cat });

  const count = classes.length + recurring.length + (gym ? 1 : 0) + dayEvents.length;
  return { count, density: densityOf(count), markers: markers.slice(0, MAX_MARKERS), holiday: Boolean(day.holiday), period: Boolean(periodOn(date, examPeriods)) };
}
