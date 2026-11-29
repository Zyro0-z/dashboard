// Formato de números y cuentas atrás en español (lógica pura).

import { diffDays } from './dates.js';

/** 7.5 → '7,5'; 6.25 → '6,25'. */
export function formatNumber(n, maxDecimals = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  const f = 10 ** maxDecimals;
  return String(Math.round(n * f) / f).replace('.', ',');
}

/** Acepta '7,5' o '7.5'. Devuelve null si está vacío o no es número. */
export function parseDecimal(str) {
  if (typeof str === 'number') return Number.isFinite(str) ? str : null;
  if (typeof str !== 'string') return null;
  const s = str.trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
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

/** Texto relativo de un hito: 'Vencido hace 2 d', 'Hoy · en 3 h', 'Mañana', 'En 5 d'. */
export function deadlineText(milestone, now, minutesUntil, urgency) {
  if (urgency === 'done') return '';
  const days = diffDays(now.date, milestone.date);
  const timed = Boolean(milestone.time);
  if (urgency === 'overdue') {
    return timed && days === 0
      ? `Vencido hace ${formatDuration(-minutesUntil)}`
      : `Vencido hace ${Math.max(1, -days)} d`;
  }
  if (days === 0) return timed ? `Hoy · en ${formatDuration(minutesUntil)}` : 'Hoy';
  if (urgency === 'soon' && timed) return `En ${formatDuration(minutesUntil)}`;
  if (days === 1) return 'Mañana';
  return `En ${days} d`;
}
