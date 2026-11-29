// Formato de números y cuentas atrás en español (lógica pura).

import { diffDays } from './dates.js';

/** 7.5 → '7,5'; 6.25 → '6,25'. */
export function formatNumber(n, maxDecimals = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  const f = 10 ** maxDecimals;
  return String(Math.round(n * f) / f).replace('.', ',');
}

const DECIMAL_RE = /^[0-9]+([.,][0-9]+)?$/;

/** Acepta '7,5' o '7.5' (solo dígitos, sin notación científica ni hexadecimal). Devuelve null si no es número. */
export function parseDecimal(str) {
  if (typeof str === 'number') return Number.isFinite(str) ? str : null;
  if (typeof str !== 'string') return null;
  const s = str.trim();
  if (!DECIMAL_RE.test(s)) return null;
  return Number(s.replace(',', '.'));
}

/** 45 → '45 min'; 195 → '3 h 15 min'; 3000 → '2 d 2 h'. */
export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return 'menos de 1 min';
  if (m < 60) return `${m} min`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return h ? `${d} d ${h} h` : `${d} d`;
}

/** Texto relativo de un evento: 'Hace 2 d', 'Hoy · en 3 h', 'Mañana', 'En 5 d'. */
export function deadlineText(event, now, minutesUntil, urgency) {
  if (urgency === 'done') return '';
  const multi = Boolean(event.endDate) && event.endDate > event.date;
  const days = diffDays(now.date, event.date);
  const timed = Boolean(event.time) && !multi;
  if (urgency === 'overdue') {
    const lateDays = diffDays(now.date, multi ? event.endDate : event.date);
    return timed && days === 0
      ? `Hace ${formatDuration(-minutesUntil)}`
      : `Hace ${Math.max(1, -lateDays)} d`;
  }
  if (days < 0) return 'En curso';
  if (days === 0) return timed ? `Hoy · en ${formatDuration(minutesUntil)}` : 'Hoy';
  if (urgency === 'soon' && timed) return `En ${formatDuration(minutesUntil)}`;
  if (days === 1) return 'Mañana';
  return `En ${days} d`;
}
