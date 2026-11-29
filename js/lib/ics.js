// Exportación de eventos a iCalendar (.ics, RFC 5545). Lógica pura.
//
// - Con hora: hasta la hora de fin, o 1 h si no la hay, en hora flotante (sin zona; el calendario lo interpreta como local).
// - Sin hora: evento de día completo.

import { addDays, addMinutes } from './dates.js';
import { categoryMap, categoryOf } from './categories.js';
import { STATUS_LABELS } from './constants.js';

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

/**
 * @param {object[]} events TODOS los eventos (todos los cuatrimestres)
 * @param {{subjects: object[], categories: object[]}} refs
 * @param {{stamp:string, calendarName?:string}} options stamp = DTSTAMP en UTC 'YYYYMMDDTHHmmssZ'
 */
export function buildICS(events, { subjects = [], categories = [] } = {}, { stamp, calendarName = 'Panel personal' } = {}) {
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

  const sorted = [...events].sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`));
  for (const m of sorted) {
    const subject = m.subjectId ? byId.get(m.subjectId) : null;
    const category = categoryOf(cats, m.categoryId);
    const summary = `${category.name}: ${m.title}${subject ? ` (${subject.code})` : ''}`;

    lines.push('BEGIN:VEVENT', `UID:${String(m.id).replace(/[^A-Za-z0-9_-]/g, '-')}@panel-personal`, `DTSTAMP:${stamp}`);
    if (m.time) {
      const end = m.endTime ? { date: m.date, time: m.endTime } : addMinutes(m.date, m.time, 60);
      lines.push(`DTSTART:${compactDate(m.date)}T${compactTime(m.time)}`);
      lines.push(`DTEND:${compactDate(end.date)}T${compactTime(end.time)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(m.date)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(addDays(m.date, 1))}`);
    }
    lines.push(`SUMMARY:${escapeText(summary)}`);
    if (m.place) lines.push(`LOCATION:${escapeText(m.place)}`);
    lines.push(`DESCRIPTION:${escapeText(describe(m, subject, category))}`);
    lines.push(`CATEGORIES:${escapeText(category.name)}`);
    if (m.status !== 'done') {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(summary)}`, 'TRIGGER:-P1D', 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}
