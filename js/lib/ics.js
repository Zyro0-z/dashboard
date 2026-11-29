// Exportación de eventos a iCalendar (.ics, RFC 5545). Lógica pura.
//
// - Con hora: hasta la hora de fin, o 1 h si no la hay, en hora flotante (sin zona; el calendario lo interpreta como local).
// - Sin hora: evento de día completo. Varios días: DTEND = último día (+1 si es de día completo).
// - Recurrentes: RRULE cuando es exacta; si el calendario no puede expresar el día (29-31 de cada mes, 29 de febrero) se
//   listan las fechas con RDATE. Las ocurrencias saltadas son EXDATE y las movidas, un VEVENT suelto.
// - Sin fecha: no se exportan (no hay nada que poner en el calendario).

import { addDays, addMinutes, diffDays, parseDate } from './dates.js';
import { nthStart } from './events.js';
import { categoryMap, categoryOf } from './categories.js';
import { DEFAULT_ALARM_MIN, STATUS_LABELS } from './constants.js';

export const CRLF = '\r\n';

export function escapeText(s) {
  return String(s ?? '')
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\n');
}

/** Pliega líneas a 75 octetos UTF-8 sin partir caracteres. */
export function foldLine(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
      limit = 74; // el espacio inicial de continuación cuenta
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

const compactDate = (d) => d.replaceAll('-', '');
const compactTime = (t) => `${t.replace(':', '')}00`;

function describe(m, subject, category) {
  const lines = [`Categoría: ${category.name}`];
  if (subject) lines.push(`Asignatura: ${subject.name}`);
  lines.push(`Estado: ${STATUS_LABELS[m.status] ?? m.status}`);
  if (m.place) lines.push(`Lugar: ${m.place}`);
  if (m.weight) lines.push(`Peso: ${m.weight} %`);
  if (typeof m.grade === 'number') lines.push(`Nota: ${m.grade}`);
  if (m.notes) lines.push(m.notes);
  if (m.checklist?.length) {
    lines.push('Subtareas:');
    for (const item of m.checklist) lines.push(`${item.done ? '[x]' : '[ ]'} ${item.text}`);
  }
  return lines.join('\n');
}

const FREQ = { weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };
const RDATE_YEARS = 5;

/** Valor de un instante: 'YYYYMMDD' o 'YYYYMMDDTHHMMSS'. */
const stamp = (date, time) => (time ? `${compactDate(date)}T${compactTime(time)}` : compactDate(date));

/** TRIGGER de una alarma que salta `min` minutos antes (0 = a la hora del evento). */
/** Preferencia (`alarmMin`, -1 = sin alarma) → valor para buildICS (null = sin alarma). */
export const alarmFromPref = (value) => (typeof value === 'number' && value >= 0 ? value : null);

export function alarmTrigger(min) {
  if (!min) return 'PT0S';
  if (min % 1440 === 0) return `-P${min / 1440}D`;
  if (min % 60 === 0) return `-PT${min / 60}H`;
  return `-PT${min}M`;
}

/** Fin de un evento (o de una ocurrencia que empieza en `date`): { date, time } o { date } si es de día completo. */
function endOf(m, date) {
  const last = m.endDate && m.endDate > m.date ? addDays(date, diffDays(m.date, m.endDate)) : date;
  if (m.time) {
    if (last !== date) return { date: last, time: m.endTime || '23:59' };
    return m.endTime ? { date, time: m.endTime } : addMinutes(date, m.time, 60);
  }
  return { date: addDays(last, 1) };
}

/** ¿La regla mensual/anual se puede decir exactamente con RRULE (sin días que no existen en algún mes)? */
function exactRule(m) {
  const { d, m: month } = parseDate(m.date);
  if (m.repeat.freq === 'monthly') return d <= 28;
  if (m.repeat.freq === 'yearly') return !(month === 2 && d === 29);
  return true;
}

function ruleLines(m) {
  const { freq, every, until } = m.repeat;
  if (exactRule(m)) {
    const parts = [`FREQ=${FREQ[freq]}`, `INTERVAL=${every}`];
    if (until) parts.push(`UNTIL=${m.time ? `${compactDate(until)}T235959` : compactDate(until)}`);
    return [`RRULE:${parts.join(';')}`];
  }
  // Días que el calendario no repite igual que la app: se listan las fechas (hasta 5 años, o el fin).
  const horizon = addDays(m.date, 366 * RDATE_YEARS);
  const dates = [];
  for (let k = 1; dates.length < 400; k++) {
    const d = nthStart(m, k);
    if (d > horizon || (until && d > until)) break;
    dates.push(stamp(d, m.time));
  }
  return dates.length ? [`RDATE${m.time ? '' : ';VALUE=DATE'}:${dates.join(',')}`] : [];
}

/**
 * @param {object[]} events TODOS los eventos (todos los cuatrimestres)
 * @param {{subjects?: object[], categories?: object[], exceptions?: object[]}} refs
 * @param {{stamp:string, calendarName?:string, alarmMin?:number|null}} options stamp = DTSTAMP en UTC 'YYYYMMDDTHHmmssZ';
 *   alarmMin = minutos de antelación de la alarma (null = sin alarma; por defecto 1 día)
 */
export function buildICS(events, { subjects = [], categories = [], exceptions = [] } = {}, { stamp: dtstamp, calendarName = 'Panel personal', alarmMin = DEFAULT_ALARM_MIN } = {}) {
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const cats = categoryMap(categories);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Panel personal//Eventos//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ];

  const uid = (id, extra = '') => `${String(id).replace(/[^A-Za-z0-9_-]/g, '-')}${extra}@panel-personal`;

  function vevent(m, { date, uidValue, repeating, exdates = [] }) {
    const subject = m.subjectId ? byId.get(m.subjectId) : null;
    const category = categoryOf(cats, m.categoryId);
    const summary = `${category.name}: ${m.title}${subject ? ` (${subject.code})` : ''}`;
    const end = endOf(m, date);
    lines.push('BEGIN:VEVENT', `UID:${uidValue}`, `DTSTAMP:${dtstamp}`);
    if (m.time) {
      lines.push(`DTSTART:${stamp(date, m.time)}`, `DTEND:${stamp(end.date, end.time)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(date)}`, `DTEND;VALUE=DATE:${compactDate(end.date)}`);
    }
    if (repeating) {
      lines.push(...ruleLines(m));
      if (exdates.length) lines.push(`EXDATE${m.time ? '' : ';VALUE=DATE'}:${exdates.map((d) => stamp(d, m.time)).join(',')}`);
    }
    lines.push(`SUMMARY:${escapeText(summary)}`);
    if (m.place) lines.push(`LOCATION:${escapeText(m.place)}`);
    lines.push(`DESCRIPTION:${escapeText(describe(m, subject, category))}`);
    lines.push(`CATEGORIES:${escapeText(category.name)}`);
    if (m.status !== 'done' && alarmMin !== null && alarmMin !== undefined) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(summary)}`, `TRIGGER:${alarmTrigger(alarmMin)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  const dated = events.filter((m) => m.date);
  const sorted = [...dated].sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`));
  for (const m of sorted) {
    if (!m.repeat) {
      vevent(m, { date: m.date, uidValue: uid(m.id) });
      continue;
    }
    const own = exceptions.filter((x) => x.eventId === m.id);
    const skipped = own.filter((x) => x.kind === 'cancel' || (x.kind === 'move' && x.toDate)).map((x) => x.date);
    vevent(m, { date: m.date, uidValue: uid(m.id), repeating: true, exdates: [...new Set(skipped)].sort() });
    for (const x of own.filter((e) => e.kind === 'move' && e.toDate)) {
      vevent({ ...m, repeat: null, time: x.start || m.time, endTime: x.end || m.endTime, place: x.room || m.place }, { date: x.toDate, uidValue: uid(m.id, `-${x.date}`) });
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** .ics de un solo evento (o de una ocurrencia concreta), con su alarma. Devuelve null si no tiene fecha. */
export function buildEventICS(event, refs, options) {
  if (!event.date) return null;
  return buildICS([event], refs, options);
}
