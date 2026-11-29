// Rutina de gimnasio: lógica pura.

import { addDays, isoWeekday, isValidTime } from './dates.js';

/**
 * Sesión de gimnasio de una fecha, o null si es día de descanso / sin configurar.
 * @param {string} date
 * @param {{weekday:number,name:string,time:string,rest:boolean}[]} routine
 * @param {Iterable<string>} doneDates fechas completadas
 */
export function gymForDate(date, routine = [], doneDates = []) {
  const weekday = isoWeekday(date);
  const entry = routine.find((r) => r.weekday === weekday);
  if (!entry || entry.rest || !entry.name || !isValidTime(entry.time)) return null;
  const done = doneDates instanceof Set ? doneDates.has(date) : [...doneDates].includes(date);
  return { date, weekday, name: entry.name, time: entry.time, done };
}

/** Entrada de la rutina para un día (con valores por defecto si no existe). */
export function routineDay(routine, weekday) {
  return routine.find((r) => r.weekday === weekday) ?? { weekday, name: '', time: '18:00', rest: true };
}

const MAX_STREAK_DAYS = 800;
const isDone = (doneDates, date) => (doneDates instanceof Set ? doneDates.has(date) : [...doneDates].includes(date));

/**
 * Racha de gimnasio: sesiones planificadas seguidas completadas, hacia atrás desde `today`. Los días de descanso no
 * rompen la racha; hoy sin hacer todavía tampoco (aún se puede hacer), pero cualquier día anterior sin hacer sí.
 * `best` es la mejor racha histórica entre las fechas conocidas (la rutina actual aplicada a esos días).
 * @returns {{current:number, best:number, todayPending:boolean}}
 */
export function gymStreak(routine, doneDates, today) {
  const planned = (date) => gymForDate(date, routine, doneDates) !== null;
  let current = 0;
  for (let i = 0; i < MAX_STREAK_DAYS; i++) {
    const date = addDays(today, -i);
    if (!planned(date)) continue;
    if (isDone(doneDates, date)) current += 1;
    else if (date === today) continue;
    else break;
  }
  const dates = [...doneDates].sort();
  let best = 0;
  if (dates.length) {
    let run = 0;
    const start = dates[0];
    for (let date = start, i = 0; date <= today && i < MAX_STREAK_DAYS; date = addDays(date, 1), i++) {
      if (!planned(date)) continue;
      if (isDone(doneDates, date)) {
        run += 1;
        best = Math.max(best, run);
      } else if (date !== today) run = 0;
    }
  }
  return { current, best: Math.max(best, current), todayPending: planned(today) && !isDone(doneDates, today) };
}

/**
 * Resumen de la semana (lunes a domingo) de `today`: sesiones planificadas y hechas, y un elemento por día.
 * @returns {{start:string, planned:number, done:number, days:{date:string, weekday:number, planned:boolean, done:boolean, today:boolean, future:boolean}[]}}
 */
export function gymWeek(routine, doneDates, today) {
  const start = addDays(today, -(isoWeekday(today) - 1));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    const planned = gymForDate(date, routine, doneDates) !== null;
    days.push({ date, weekday: i + 1, planned, done: planned && isDone(doneDates, date), today: date === today, future: date > today });
  }
  return { start, planned: days.filter((d) => d.planned).length, done: days.filter((d) => d.done).length, days };
}
