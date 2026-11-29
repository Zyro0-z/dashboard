// Urgencia y orden de «Próximos» (lógica pura).
//
// Urgencias: 'overdue' < 'today' < 'soon' (≤48 h) < 'week' (≤7 d) < 'later' < 'done'.
// Un evento sin hora vence a las 23:59 de su fecha.

import { diffDays, realMinutesBetween } from './dates.js';
import { deadlineText } from './format.js';

export const URGENCY_ORDER = ['overdue', 'today', 'soon', 'week', 'later', 'done'];
const SOON_MINUTES = 48 * 60;

/** Fecha y hora de vencimiento: un evento de varios días vence al terminar (su hora de fin, o el final del día). */
export function dueOf(event) {
  const multi = Boolean(event.endDate) && event.endDate > event.date;
  return multi ? { date: event.endDate, time: event.endTime || '23:59' } : { date: event.date, time: event.time || '23:59' };
}

/** Minutos hasta el vencimiento (negativo si ya pasó). */
export function minutesUntil(event, now) {
  const due = dueOf(event);
  return realMinutesBetween(now.date, now.time, due.date, due.time);
}

export function classifyUrgency(event, now) {
  if (event.status === 'done') return 'done';
  const mins = minutesUntil(event, now);
  if (mins < 0) return 'overdue';
  // En curso (varios días que ya empezaron) o que vence hoy.
  if (event.date <= now.date && dueOf(event).date >= now.date) return 'today';
  if (realMinutesBetween(now.date, now.time, event.date, event.time || '23:59') <= SOON_MINUTES) return 'soon';
  if (diffDays(now.date, event.date) <= 7) return 'week';
  return 'later';
}

/** Añade urgencia, minutos y texto de cuenta atrás a cada evento, ordenados por urgencia. */
export function sortRadar(events, now) {
  const rows = events.map((event) => {
    const urgency = classifyUrgency(event, now);
    const mins = minutesUntil(event, now);
    return { event, urgency, minutes: mins, text: deadlineText(event, now, mins, urgency) };
  });

  const key = (r) => `${dueOf(r.event).date}T${dueOf(r.event).time}`;
  rows.sort((a, b) => {
    const byUrgency = URGENCY_ORDER.indexOf(a.urgency) - URGENCY_ORDER.indexOf(b.urgency);
    if (byUrgency) return byUrgency;
    // Los hechos: más recientes primero; el resto: el más cercano primero.
    const order = key(a).localeCompare(key(b));
    return a.urgency === 'done' ? -order : order;
  });
  return rows;
}

export const RADAR_WINDOW_DAYS = 60;

/**
 * Limita lo que pinta «Próximos» (CC-024): los pendientes vencidos se ven siempre; el resto, solo a ≤ 60 días vista, y los
 * hechos, solo si son de los últimos 60 días. Lo demás queda tras «Ver todos».
 * @returns {{shown: object[], hidden: number}}
 */
export function limitRadar(rows, today, days = RADAR_WINDOW_DAYS) {
  const shown = rows.filter(({ urgency, event }) => {
    if (urgency === 'overdue') return true;
    const away = diffDays(today, event.date);
    return urgency === 'done' ? Math.abs(away) <= days : away <= days;
  });
  return { shown, hidden: rows.length - shown.length };
}

/** Eventos de hoy o de las próximas 48 h (pendientes) para el banner de alerta. */
export function alertInfo(events, now) {
  const items = [];
  for (const event of events) {
    const urgency = classifyUrgency(event, now);
    if (urgency === 'today' || urgency === 'soon') items.push({ event, urgency });
  }
  items.sort((a, b) => minutesUntil(a.event, now) - minutesUntil(b.event, now));
  if (!items.length) return null;
  return { state: items.some((i) => i.urgency === 'today') ? 'today' : 'soon', items };
}
