// Fechas locales como strings 'YYYY-MM-DD' y horas 'HH:mm'.
// Aritmética civil pura (sin Date, sin UTC, sin toISOString): inmune a zona horaria y DST.
// Días de la semana ISO: 1 = lunes … 7 = domingo.

const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const MONTH_NAMES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const pad = (n, len = 2) => String(n).padStart(len, '0');

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y, m) {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export function isValidDate(s) {
  if (typeof s !== 'string') return false;
  const match = RE_DATE.exec(s);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function isValidTime(s) {
  return typeof s === 'string' && RE_TIME.test(s);
}

export function parseDate(s) {
  if (!isValidDate(s)) throw new Error(`Fecha no válida: ${s}`);
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export function formatDate({ y, m, d }) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

// Algoritmo de Howard Hinnant (días desde 1970-01-01 en calendario gregoriano proléptico).
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

export function dateToDays(s) {
  const { y, m, d } = parseDate(s);
  return daysFromCivil(y, m, d);
}

export function daysToDate(n) {
  return formatDate(civilFromDays(n));
}

export function addDays(s, n) {
  return daysToDate(dateToDays(s) + n);
}

/** Días de a hasta b (b - a). Positivo si b es posterior. */
export function diffDays(a, b) {
  return dateToDays(b) - dateToDays(a);
}

/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
export function isoWeekday(s) {
  // 1970-01-01 fue jueves (4).
  const n = dateToDays(s);
  return ((((n + 3) % 7) + 7) % 7) + 1;
}

export function compareDates(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function startOfMonth(s) {
  const { y, m } = parseDate(s);
  return formatDate({ y, m, d: 1 });
}

/** Suma meses conservando el día cuando existe (si no, el último del mes). */
export function addMonths(s, n) {
  const { y, m, d } = parseDate(s);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return formatDate({ y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) });
}

/** Próxima fecha (estrictamente posterior a s) cuyo día ISO sea `iso`. */
export function nextWeekday(s, iso) {
  const current = isoWeekday(s);
  let delta = (iso - current + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(s, delta);
}

export function timeToMinutes(t) {
  if (!isValidTime(t)) throw new Error(`Hora no válida: ${t}`);
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
}

export function minutesToTime(min) {
  const clamped = Math.max(0, Math.min(1439, Math.round(min)));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

/** Minutos desde (dateA, timeA) hasta (dateB, timeB). */
export function minutesBetween(dateA, timeA, dateB, timeB) {
  return diffDays(dateA, dateB) * 1440 + (timeToMinutes(timeB) - timeToMinutes(timeA));
}

/** Último domingo del mes (YYYY-MM-DD). */
export function lastSunday(y, m) {
  const last = formatDate({ y, m, d: daysInMonth(y, m) });
  return addDays(last, -(isoWeekday(last) % 7));
}

/**
 * ¿Rige el horario de verano de Europa/Madrid a esa hora civil? Desde el último domingo de marzo (02:00 → 03:00)
 * hasta el último de octubre (03:00 → 02:00). Una hora ambigua (02:00–03:00 de octubre) cuenta como verano.
 */
export function isDstMadrid(date, time) {
  const { y } = parseDate(date);
  const stamp = `${date}T${time}`;
  return stamp >= `${lastSunday(y, 3)}T02:00` && stamp < `${lastSunday(y, 10)}T03:00`;
}

/**
 * Minutos REALES entre dos instantes civiles de Europa/Madrid: como minutesBetween pero descontando la hora que
 * falta (marzo) o sobra (octubre) entre ambos. Solo para cuentas atrás: la aritmética civil sigue siendo la base.
 */
export function realMinutesBetween(dateA, timeA, dateB, timeB) {
  const shift = (Number(isDstMadrid(dateB, timeB)) - Number(isDstMadrid(dateA, timeA))) * 60;
  return minutesBetween(dateA, timeA, dateB, timeB) - shift;
}

/** Suma minutos a una fecha+hora, desbordando al día siguiente/anterior si hace falta. */
export function addMinutes(date, time, mins) {
  const total = timeToMinutes(time) + mins;
  const dayShift = Math.floor(total / 1440);
  const rest = ((total % 1440) + 1440) % 1440;
  return { date: addDays(date, dayShift), time: minutesToTime(rest) };
}

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function weekdayName(iso) {
  return WEEKDAY_NAMES[iso - 1];
}

export function monthName(m) {
  return MONTH_NAMES[m - 1];
}

/** 'domingo, 29 de noviembre' */
export function formatLongDate(s) {
  const { m, d } = parseDate(s);
  return `${weekdayName(isoWeekday(s))}, ${d} de ${monthName(m)}`;
}

/** '29 nov' */
export function formatShortDate(s) {
  const { m, d } = parseDate(s);
  return `${d} ${monthName(m).slice(0, 3)}`;
}

/** 'noviembre 2026' */
export function formatMonthTitle(s) {
  const { y, m } = parseDate(s);
  return `${monthName(m)} ${y}`;
}
