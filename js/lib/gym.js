// Rutina de gimnasio: lógica pura.

import { isoWeekday, isValidTime } from './dates.js';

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
