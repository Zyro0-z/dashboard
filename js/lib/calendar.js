// Calendario mensual (lógica pura): rejilla de semanas y resumen por día.

import { daysInMonth, formatDate, isoWeekday, parseDate, addDays } from './dates.js';
import { gymForDate } from './gym.js';
import { isActiveClass, resolveDay } from './schedule.js';
import { MILESTONE_TYPES } from './constants.js';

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
 * @returns {{count:number, density:number, markers:string[], holiday:boolean}}
 *   markers: como máximo uno por tipo, en orden fijo (class, gym, exam, delivery, work, defense).
 */
export function dayInfo(date, { blocks = [], exceptions = [], milestones = [], gymRoutine = [], gymDone = new Set() } = {}) {
  const day = resolveDay(date, { blocks, exceptions });
  const classes = day.classes.filter(isActiveClass);
  const gym = gymForDate(date, gymRoutine, gymDone);
  const dayMilestones = milestones.filter((m) => m.date === date);

  const markers = [];
  if (classes.length) markers.push('class');
  if (gym) markers.push('gym');
  for (const type of MILESTONE_TYPES) {
    if (dayMilestones.some((m) => m.type === type)) markers.push(type);
  }

  const count = classes.length + (gym ? 1 : 0) + dayMilestones.length;
  return { count, density: densityOf(count), markers, holiday: Boolean(day.holiday) };
}
