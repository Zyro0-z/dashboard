// Añadir en lenguaje natural (lógica pura): «práctica de coche mañana a la 1:30» → título, fecha, hora y categoría.
// Solo reconoce lo que está claro; lo que no, se queda en el título. No hace red ni usa el reloj: la fecha de hoy es un parámetro.

import { addDays, daysInMonth, isValidDate, minutesToTime, nextWeekday, parseDate, formatDate } from './dates.js';
import { fold } from './search.js';

const WEEKDAYS = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7 };
const MONTHS = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const NUMBER_WORDS = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
const HOUR = '(\\d{1,2}|una|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)';
const MINUTES = '(?:[:.h](\\d{2}))?';
const PERIOD = '(?:\\s+(?:de la|por la|en la)\\s+(manana|tarde|noche|madrugada)|\\s*(am|pm))?';
const CONNECTORS = new Set(['a', 'el', 'la', 'las', 'los', 'de', 'del', 'para', 'que', 'en', 'dia', 'por', 'y', 'hasta', 'desde']);

const hourOf = (token) => (/^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token]);

/** Hora de 24 h a partir de la hora dicha y su franja; sin franja, de 1 a 7 es de la tarde (nadie queda a la 1:30 de la madrugada). */
function to24(hour, period) {
  if (period === 'tarde' || period === 'pm') return hour < 12 ? hour + 12 : hour;
  if (period === 'noche') return hour === 12 ? 0 : hour < 12 && hour >= 6 ? hour + 12 : hour;
  if (period === 'manana' || period === 'am' || period === 'madrugada') return hour === 12 ? 0 : hour;
  return hour >= 1 && hour <= 7 ? hour + 12 : hour;
}

const validClock = (h, m) => Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;

/** Quita del texto (original y plegado, misma longitud) un tramo y deja un espacio. */
function cut(state, start, end) {
  const blank = ' '.repeat(end - start);
  state.original = state.original.slice(0, start) + blank + state.original.slice(end);
  state.folded = state.folded.slice(0, start) + blank + state.folded.slice(end);
}

function take(state, regex) {
  const match = regex.exec(state.folded);
  if (!match) return null;
  cut(state, match.index, match.index + match[0].length);
  return match;
}

function parseTime(state, hint = null) {
  // Rango: «de 10 a 12», «de las 5 a las 7:30»
  let m = take(state, new RegExp(`\\bde\\s+(?:las?\\s+)?${HOUR}${MINUTES}\\s*(?:h|horas)?\\s+a\\s+(?:las?\\s+)?${HOUR}${MINUTES}\\b${PERIOD}`));
  if (m) {
    const period = m[5] ?? m[6] ?? hint;
    let startHour = to24(hourOf(m[1]), period);
    let endHour = to24(hourOf(m[3]), period);
    if (endHour <= startHour && endHour < 12 && period == null) endHour += 12;
    const start = [startHour, Number(m[2] ?? 0)];
    const end = [endHour, Number(m[4] ?? 0)];
    if (validClock(...start) && validClock(...end) && start[0] * 60 + start[1] < end[0] * 60 + end[1]) {
      return { time: minutesToTime(start[0] * 60 + start[1]), endTime: minutesToTime(end[0] * 60 + end[1]) };
    }
  }
  // «a las 10», «a la 1:30», «a las 5 y media», «a las 8 menos cuarto», «a las 10 de la noche»
  m = take(state, new RegExp(`\\ba\\s+las?\\s+${HOUR}${MINUTES}(?:\\s+(y media|y cuarto|menos cuarto|y \\d{1,2}|menos \\d{1,2}|en punto))?\\b${PERIOD}`));
  if (!m) m = take(state, new RegExp(`\\b(\\d{1,2})[:.h](\\d{2})()\\b${PERIOD}`));
  if (!m) m = take(state, new RegExp(`\\b(\\d{1,2})()()\\s*(?:h\\b|horas\\b)${PERIOD}`));
  if (!m && take(state, /\b(?:a\s+)?(?:medio\s?dia|mediodia)\b/)) return { time: '12:00', endTime: '' };
  if (!m) return null;
  const period = m[4] ?? m[5] ?? hint;
  const hour = hourOf(m[1]);
  let minutes = Number(m[2] ?? 0);
  let shift = 0;
  const words = m[3] ?? '';
  if (words === 'y media') minutes = 30;
  else if (words === 'y cuarto') minutes = 15;
  else if (words === 'menos cuarto') shift = -15;
  else if (/^y \d/.test(words)) minutes = Number(words.slice(2));
  else if (/^menos \d/.test(words)) shift = -Number(words.slice(6));
  let total = to24(hour, period) * 60 + minutes + shift;
  if (total < 0) total += 24 * 60;
  const h = Math.floor(total / 60);
  const min = total % 60;
  if (!validClock(h, min) || hour > 24) return null;
  return { time: minutesToTime(total), endTime: '' };
}

function resolveDayMonth(today, day, month, year = null) {
  const base = parseDate(today);
  let y = year ?? base.y;
  if (year != null && year < 100) y = 2000 + year;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(y, month)) return null;
  let date = formatDate({ y, m: month, d: day });
  if (year == null && date < today) date = formatDate({ y: y + 1, m: month, d: day });
  return isValidDate(date) ? date : null;
}

function parseDateWords(state, today) {
  let m = take(state, /\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    if (isValidDate(iso)) return iso;
  }
  if (take(state, /\bpasado\s+manana\b/)) return addDays(today, 2);
  if (take(state, /\b(?:hoy|esta\s+(?:tarde|noche|manana))\b/)) return today;
  if (take(state, /\bmanana\b/)) return addDays(today, 1);
  m = take(state, /\b(?:dentro\s+de|en)\s+(\d{1,3}|una|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+(dias?|semanas?)\b/);
  if (m) return addDays(today, hourOf(m[1]) * (m[2].startsWith('semana') ? 7 : 1));
  if (take(state, /\b(?:este\s+|el\s+)?(?:fin\s+de\s+semana|finde)\b/)) return nextWeekday(today, 6);
  if (take(state, /\b(?:la\s+)?(?:semana\s+que\s+viene|proxima\s+semana)\b/)) return addDays(today, 7);
  const named = /\b(?:el\s+)?(\d{1,2})\s+de\s+([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?\b/.exec(state.folded);
  if (named && MONTHS[named[2]]) {
    cut(state, named.index, named.index + named[0].length);
    return resolveDayMonth(today, Number(named[1]), MONTHS[named[2]], named[3] ? Number(named[3]) : null);
  }
  m = take(state, /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) return resolveDayMonth(today, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null);
  const weekdayRe = /\b(?:el\s+)?(?:(?:este|proximo|que\s+viene)\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+que\s+viene)?\b/;
  m = weekdayRe.exec(state.folded);
  if (m) {
    const weekday = WEEKDAYS[m[1]];
    const after = /^\s+(\d{1,2})\b(?!\s*[:.h]\d|\s*(?:h|horas)\b)/.exec(state.folded.slice(m.index + m[0].length));
    if (after) {
      // «el viernes 4»: si el día del mes cae en ese día de la semana, es la fecha; si no, el número se queda en el título
      for (let i = 0; i <= 60; i += 1) {
        const day = addDays(today, i);
        if (parseDate(day).d === Number(after[1]) && nextWeekday(addDays(day, -1), weekday) === day) {
          cut(state, m.index, m.index + m[0].length + after[0].length);
          return day;
        }
      }
    }
    cut(state, m.index, m.index + m[0].length);
    return nextWeekday(today, weekday);
  }
  m = take(state, /\bel\s+(\d{1,2})\b(?!\s*[:.h]\d)/);
  if (m) {
    const { y, m: month } = parseDate(today);
    const day = Number(m[1]);
    const here = resolveDayMonth(today, day, month, y);
    if (here && here >= today) return here;
    const next = month === 12 ? { y: y + 1, m: 1 } : { y, m: month + 1 };
    return resolveDayMonth(formatDate({ y: next.y, m: next.m, d: 1 }), day, next.m, next.y);
  }
  return null;
}

const stem = (word) => word.replace(/s$/, '');

/** Palabras que sugieren una categoría por defecto (ids fijos de DEFAULT_CATEGORIES); solo cuentan si el nombre no encaja. */
const KEYWORDS = {
  'cat-exam': ['examen', 'parcial', 'control', 'test', 'recuperacion', 'convocatoria'],
  'cat-delivery': ['entrega', 'entregar', 'tarea', 'deberes', 'ejercicios', 'boletin'],
  'cat-work': ['proyecto', 'trabajo', 'informe', 'memoria', 'tfg', 'tfm'],
  'cat-defense': ['defensa', 'exposicion', 'presentacion'],
  'cat-medical': ['medico', 'dentista', 'doctor', 'doctora', 'oculista', 'analisis', 'cita', 'fisio', 'fisioterapeuta'],
  'cat-driving': ['coche', 'conducir', 'autoescuela', 'carnet'],
};

const wordsOf = (text) => fold(text).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Categoría por nombre: cuenta si TODAS las palabras (de 4 letras o más) de su nombre aparecen en el texto; gana la que más
 * palabras tenga («Prácticas de coche» no se confunde con «práctica de laboratorio»). Si ninguna, por palabras clave.
 */
function matchCategory(folded, categories) {
  const words = new Set(wordsOf(folded).map(stem));
  let best = null;
  let bestScore = 0;
  for (const category of categories) {
    const own = wordsOf(category.name).filter((w) => w.length >= 4).map(stem);
    if (own.length && own.every((w) => words.has(w)) && own.length > bestScore) {
      best = category;
      bestScore = own.length;
    }
  }
  if (best) return best;
  for (const category of categories) {
    if ((KEYWORDS[category.id] ?? []).some((k) => words.has(stem(k)))) return category;
  }
  return null;
}

function matchSubject(folded, subjects) {
  const text = ` ${folded.replace(/[^a-z0-9]+/g, ' ')} `;
  return (
    subjects.find((s) => fold(s.name).trim() && text.includes(` ${fold(s.name).replace(/[^a-z0-9]+/g, ' ').trim()} `)) ??
    subjects.find((s) => s.code && text.includes(` ${fold(s.code).replace(/[^a-z0-9]+/g, ' ').trim()} `)) ??
    null
  );
}

function cleanTitle(original) {
  const parts = original.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  while (parts.length && CONNECTORS.has(fold(parts[0]))) parts.shift();
  while (parts.length && CONNECTORS.has(fold(parts[parts.length - 1]))) parts.pop();
  const text = parts.join(' ').replace(/^[,;:.\-–]+|[,;:.\-–]+$/g, '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/**
 * @param {string} text lo que escribe o dicta la persona
 * @param {{today:string, categories?:{id:string,name:string,graded?:boolean}[], subjects?:{id:string,name:string,code?:string}[]}} ctx
 * @returns {{title:string, date:string|null, time:string, endTime:string, categoryId:string|null, subjectId:string|null, understood:boolean}}
 *   `understood`: se reconoció algo más que el título (fecha, hora o categoría).
 */
export function parseQuick(text, { today, categories = [], subjects = [] }) {
  const raw = String(text ?? '');
  const state = { original: raw, folded: fold(raw) };
  const result = { title: '', date: null, time: '', endTime: '', categoryId: null, subjectId: null, understood: false };

  const hintMatch = /\b(?:por|de|en)\s+la\s+(manana|tarde|noche|madrugada)\b/.exec(state.folded);
  const clock = parseTime(state, hintMatch?.[1] ?? null);
  if (clock) {
    Object.assign(result, clock);
    const left = /\b(?:por|de|en)\s+la\s+(?:manana|tarde|noche|madrugada)\b/.exec(state.folded);
    if (left) cut(state, left.index, left.index + left[0].length);
  } else if (hintMatch) {
    cut(state, hintMatch.index, hintMatch.index + hintMatch[0].length);
  }
  result.date = parseDateWords(state, today);

  const title = cleanTitle(state.original);
  result.title = title || raw.trim();

  // Categoría y asignatura se buscan en todo el texto original (no se quitan del título)
  const whole = fold(raw);
  const category = matchCategory(whole, categories);
  if (category) result.categoryId = category.id;
  const subject = matchSubject(whole, subjects);
  if (subject && (!category || category.graded)) result.subjectId = subject.id;

  result.understood = Boolean(result.date || result.time || result.categoryId);
  return result;
}
