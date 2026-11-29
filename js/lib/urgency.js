// Urgencia y orden del Radar de entregas (lógica pura).
//
// Urgencias: 'overdue' < 'today' < 'soon' (≤48 h) < 'week' (≤7 d) < 'later' < 'done'.
// Un hito sin hora vence a las 23:59 de su fecha.

import { diffDays, minutesBetween } from './dates.js';
import { deadlineText } from './format.js';

export const URGENCY_ORDER = ['overdue', 'today', 'soon', 'week', 'later', 'done'];
const SOON_MINUTES = 48 * 60;

/** Minutos hasta el vencimiento (negativo si ya pasó). */
export function minutesUntil(milestone, now) {
  return minutesBetween(now.date, now.time, milestone.date, milestone.time || '23:59');
}

export function classifyUrgency(milestone, now) {
  if (milestone.status === 'done') return 'done';
  const mins = minutesUntil(milestone, now);
  if (mins < 0) return 'overdue';
  if (milestone.date === now.date) return 'today';
  if (mins <= SOON_MINUTES) return 'soon';
  if (diffDays(now.date, milestone.date) <= 7) return 'week';
  return 'later';
}

/** Añade urgencia, minutos y texto de cuenta atrás a cada hito, ordenados por urgencia. */
export function sortRadar(milestones, now) {
  const rows = milestones.map((milestone) => {
    const urgency = classifyUrgency(milestone, now);
    const mins = minutesUntil(milestone, now);
    return { milestone, urgency, minutes: mins, text: deadlineText(milestone, now, mins, urgency) };
  });

  const key = (r) => `${r.milestone.date}T${r.milestone.time || '23:59'}`;
  rows.sort((a, b) => {
    const byUrgency = URGENCY_ORDER.indexOf(a.urgency) - URGENCY_ORDER.indexOf(b.urgency);
    if (byUrgency) return byUrgency;
    // Los entregados: más recientes primero; el resto: el más cercano primero.
    const order = key(a).localeCompare(key(b));
    return a.urgency === 'done' ? -order : order;
  });
  return rows;
}

/** Hitos de hoy o de las próximas 48 h (no entregados) para el banner de alerta. */
export function alertInfo(milestones, now) {
  const items = [];
  for (const milestone of milestones) {
    const urgency = classifyUrgency(milestone, now);
    if (urgency === 'today' || urgency === 'soon') items.push({ milestone, urgency });
  }
  items.sort((a, b) => minutesUntil(a.milestone, now) - minutesUntil(b.milestone, now));
  if (!items.length) return null;
  return { state: items.some((i) => i.urgency === 'today') ? 'today' : 'soon', items };
}
