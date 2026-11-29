// Periodos de exámenes por cuatrimestre (lógica pura).

import { TERMS } from './constants.js';
import { diffDays } from './dates.js';

export const sortPeriods = (periods) => [...periods].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));

/** Periodo que cubre `date` (el que empieza antes si hay varios), o null. */
export function periodOn(date, periods) {
  return sortPeriods(periods).find((p) => p.start <= date && date <= p.end) ?? null;
}

/** Periodos de un cuatrimestre. */
export const periodsOfTerm = (periods, term) => sortPeriods(periods.filter((p) => p.term === term));

/** Estado respecto a hoy: 'active' (hoy dentro), 'upcoming' o 'past'. */
export function periodState(period, today) {
  if (period.end < today) return 'past';
  if (period.start > today) return 'upcoming';
  return 'active';
}

/** Días hasta que empieza (0 si ya empezó), o null si ya terminó. */
export function daysToPeriod(period, today) {
  if (period.end < today) return null;
  return period.start <= today ? 0 : diffDays(today, period.start);
}

/** Próximo periodo (activo o futuro) de cualquiera de los cuatrimestres. */
export function nextPeriod(periods, today) {
  return sortPeriods(periods).find((p) => p.end >= today) ?? null;
}

export const periodTerms = () => [...TERMS];
