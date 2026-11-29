// Búsqueda global (lógica pura) sobre eventos, clases, actividades y asignaturas.
//
// Sin acentos ni mayúsculas; cada palabra de la consulta debe aparecer (Y) en algún campo de la entrada. La puntuación
// premia el título (empieza por / palabra que empieza por / contiene) y, a igualdad, lo más próximo en el tiempo.
// Los resultados llevan `marks` (tramos [inicio, fin) del título original a resaltar).

import { CLASS_TYPE_LABELS } from './constants.js';
import { diffDays, WEEKDAY_NAMES } from './dates.js';

export const SEARCH_LIMIT = 40;
export const MIN_QUERY = 2;

/** Minúsculas y sin diacríticos, conservando la longitud (un carácter → un carácter) para poder resaltar sobre el original. */
export function fold(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const base = ch.normalize('NFD')[0].toLowerCase();
    out += base.length === 1 ? base : ch;
    if (ch.length > 1) out += ' '.repeat(ch.length - 1); // pares sustitutos: conserva el índice
  }
  return out;
}

export const tokens = (query) => fold(query).split(/\s+/).filter(Boolean);

/** Tramos [a, b) de `title` donde aparece alguna palabra de la consulta. */
export function marksOf(title, words) {
  const folded = fold(title);
  const spans = [];
  for (const word of words) {
    let from = 0;
    for (let at = folded.indexOf(word, from); at !== -1; at = folded.indexOf(word, from)) {
      spans.push([at, at + word.length]);
      from = at + word.length;
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }
  return merged;
}

function titleScore(title, words) {
  const folded = fold(title);
  let best = 0;
  for (const w of words) {
    if (folded.startsWith(w)) best = Math.max(best, 30);
    else if (folded.includes(` ${w}`)) best = Math.max(best, 20);
    else if (folded.includes(w)) best = Math.max(best, 10);
  }
  return best;
}

/**
 * @param {string} query
 * @param {{events?:object[], blocks?:object[], activities?:object[], subjects?:object[], categories?:object[]}} data  registros vivos
 * @param {{today?:string, limit?:number}} [options]
 * @returns {{kind:'event'|'class'|'activity'|'subject', id:string, title:string, subtitle:string, date:string|null, score:number, marks:number[][], ref:object}[]}
 */
export function searchAll(query, { events = [], blocks = [], activities = [], subjects = [], categories = [] } = {}, { today = null, limit = SEARCH_LIMIT } = {}) {
  const words = tokens(query);
  if (!words.length || words.join('').length < MIN_QUERY) return [];
  const subjectsById = new Map(subjects.map((s) => [s.id, s]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const out = [];

  const consider = (kind, ref, title, subtitle, date, fields) => {
    const haystack = fold(`${title} ${fields.filter(Boolean).join(' ')}`);
    if (!words.every((w) => haystack.includes(w))) return;
    let score = titleScore(title, words);
    if (date && today) {
      const away = diffDays(today, date);
      score += away >= 0 ? Math.max(0, 9 - Math.floor(away / 30)) : 0; // lo próximo y lo futuro primero
    }
    out.push({ kind, id: ref.id, title, subtitle, date, score, marks: marksOf(title, words), ref });
  };

  for (const e of events) {
    const subject = e.subjectId ? subjectsById.get(e.subjectId) : null;
    const category = categoriesById.get(e.categoryId);
    consider('event', e, e.title, [category?.name, subject?.code].filter(Boolean).join(' · '), e.date ?? null, [
      e.place, e.notes, category?.name, subject?.name, subject?.code, ...(e.checklist ?? []).map((c) => c.text),
    ]);
  }
  for (const b of blocks) {
    const subject = subjectsById.get(b.subjectId);
    if (!subject) continue;
    const day = WEEKDAY_NAMES[b.weekday - 1] ?? '';
    consider('class', b, subject.name, `${day} ${b.start}–${b.end}`, null, [subject.code, subject.teacher, b.room, CLASS_TYPE_LABELS[b.type], day]);
  }
  for (const a of activities) {
    const category = categoriesById.get(a.categoryId);
    consider('activity', a, a.title, [category?.name, `${a.start}–${a.end}`].filter(Boolean).join(' · '), null, [a.room, category?.name]);
  }
  for (const s of subjects) consider('subject', s, s.name, s.code, null, [s.code, s.teacher, s.notes]);

  out.sort((a, b) => b.score - a.score || (a.date ?? '9').localeCompare(b.date ?? '9') || a.title.localeCompare(b.title) || String(a.id).localeCompare(String(b.id)));
  return out.slice(0, limit);
}
