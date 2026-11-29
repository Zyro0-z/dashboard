// Normalización y validación de entidades (lógica pura). Cada validate* devuelve string[] de errores.

import {
  CATEGORY_COLORS, CATEGORY_ICONS, CLASS_TYPES, EMPHASES, EXCEPTION_KINDS, STATUSES, SUBJECT_COLORS, TERMS, THEMES,
} from './constants.js';
import { isValidDate, isValidTime } from './dates.js';

const isStr = (v) => typeof v === 'string';
const isNonEmpty = (v) => isStr(v) && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const trimOr = (v, fallback = '') => (isStr(v) ? v.trim() : fallback);

/** Identificadores: solo letras, cifras, «_» y «-» (los genera newId). Sin esto, un id con saltos de línea se inyectaría en el .ics (CC-013). */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const isValidId = (v) => isStr(v) && ID_RE.test(v);

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Primer mensaje «el elemento N de la lista no es un objeto», o null si todas las listas contienen solo objetos. */
export function firstNonObject(source, names) {
  for (const name of names) {
    if (!Array.isArray(source[name])) continue;
    const index = source[name].findIndex((record) => !isPlainObject(record));
    if (index !== -1) return `«${name}»: el elemento ${index + 1} no es un objeto.`;
  }
  return null;
}

export function isValidUrl(s) {
  if (!isStr(s) || s.trim() === '') return false;
  try {
    const u = new URL(s.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

// ---------- Asignatura ----------
export function normalizeSubject(s) {
  return {
    id: s.id,
    name: trimOr(s.name),
    code: trimOr(s.code),
    color: Number(s.color),
    teacher: trimOr(s.teacher),
    notes: trimOr(s.notes),
    term: s.term,
  };
}

export function validateSubject(s) {
  const e = [];
  if (!isNonEmpty(s.id)) e.push('Falta el identificador de la asignatura.');
  else if (!isValidId(s.id)) e.push('El identificador no es válido.');
  if (!isNonEmpty(s.name)) e.push('Escribe el nombre de la asignatura.');
  else if (s.name.length > 80) e.push('El nombre es demasiado largo (máx. 80).');
  if (!isNonEmpty(s.code)) e.push('Escribe las siglas.');
  else if (s.code.length > 10) e.push('Las siglas son demasiado largas (máx. 10).');
  if (!SUBJECT_COLORS.includes(s.color)) e.push('Elige un color.');
  if (!TERMS.includes(s.term)) e.push('Elige el cuatrimestre.');
  return e;
}

// ---------- Bloque de horario ----------
export function normalizeBlock(b) {
  return {
    id: b.id,
    subjectId: b.subjectId,
    weekday: Number(b.weekday),
    start: b.start,
    end: b.end,
    room: trimOr(b.room),
    type: b.type,
  };
}

export function validateBlock(b) {
  const e = [];
  if (!isNonEmpty(b.id)) e.push('Falta el identificador del bloque.');
  else if (!isValidId(b.id)) e.push('El identificador no es válido.');
  if (!isNonEmpty(b.subjectId)) e.push('Elige la asignatura.');
  if (!Number.isInteger(b.weekday) || b.weekday < 1 || b.weekday > 7) e.push('Elige el día de la semana.');
  if (!isValidTime(b.start)) e.push('La hora de inicio no es válida.');
  if (!isValidTime(b.end)) e.push('La hora de fin no es válida.');
  if (isValidTime(b.start) && isValidTime(b.end) && b.start >= b.end) e.push('La hora de fin debe ser posterior a la de inicio.');
  if (!CLASS_TYPES.includes(b.type)) e.push('Elige el tipo de clase.');
  return e;
}

// ---------- Excepción ----------
export function normalizeException(x) {
  return {
    id: x.id,
    date: x.date,
    kind: x.kind,
    blockId: x.kind === 'holiday' ? null : x.blockId || null,
    activityId: x.kind === 'holiday' ? null : x.activityId || null,
    room: x.kind === 'move' ? trimOr(x.room) : '',
    start: x.kind === 'move' ? x.start || '' : '',
    end: x.kind === 'move' ? x.end || '' : '',
    label: trimOr(x.label),
  };
}

export function validateException(x) {
  const e = [];
  if (!isNonEmpty(x.id)) e.push('Falta el identificador de la excepción.');
  else if (!isValidId(x.id)) e.push('El identificador no es válido.');
  if (!isValidDate(x.date)) e.push('La fecha no es válida.');
  if (!EXCEPTION_KINDS.includes(x.kind)) e.push('Elige el tipo de excepción.');
  if (x.kind === 'cancel' || x.kind === 'move') {
    const hasBlock = isNonEmpty(x.blockId);
    const hasActivity = isNonEmpty(x.activityId);
    if (!hasBlock && !hasActivity) e.push('Elige qué se ve afectado.');
    else if (hasBlock && hasActivity) e.push('Una excepción afecta a una sola cosa.');
  }
  if (x.kind === 'move') {
    if (!x.room && !x.start && !x.end) e.push('Indica el aula o la hora nuevas.');
    if (x.start && !isValidTime(x.start)) e.push('La hora de inicio no es válida.');
    if (x.end && !isValidTime(x.end)) e.push('La hora de fin no es válida.');
    if (x.start && x.end && isValidTime(x.start) && isValidTime(x.end) && x.start >= x.end) {
      e.push('La hora de fin debe ser posterior a la de inicio.');
    }
  }
  return e;
}

/**
 * Otra excepción (distinta de `exception`) para la misma clase/actividad y el mismo día, o null.
 * Los festivos no tienen objetivo y no cuentan.
 */
export function findDuplicateException(list, exception) {
  if (exception.kind === 'holiday') return null;
  const target = exception.blockId ? ['blockId', exception.blockId] : exception.activityId ? ['activityId', exception.activityId] : null;
  if (!target) return null;
  return list.find((x) => x.id !== exception.id && x.kind !== 'holiday' && x.date === exception.date && x[target[0]] === target[1]) ?? null;
}

// ---------- Evento ----------
export function normalizeChecklistItem(i) {
  return { id: i.id, text: trimOr(i.text), done: Boolean(i.done) };
}

export function normalizeEvent(m) {
  return {
    id: m.id,
    title: trimOr(m.title),
    categoryId: m.categoryId,
    date: m.date,
    time: m.time ? m.time : null,
    endTime: m.endTime ? m.endTime : null,
    place: trimOr(m.place),
    notes: trimOr(m.notes),
    status: m.status,
    subjectId: isNonEmpty(m.subjectId) ? m.subjectId : null,
    weight: isNum(m.weight) ? m.weight : 0,
    grade: isNum(m.grade) ? m.grade : null,
    checklist: Array.isArray(m.checklist) ? m.checklist.map(normalizeChecklistItem).filter((i) => i.text !== '') : [],
  };
}

export function validateEvent(m) {
  const e = [];
  if (!isNonEmpty(m.id)) e.push('Falta el identificador del evento.');
  else if (!isValidId(m.id)) e.push('El identificador no es válido.');
  if (!isNonEmpty(m.categoryId)) e.push('Elige una categoría.');
  if (!isNonEmpty(m.title)) e.push('Escribe un título.');
  else if (m.title.length > 120) e.push('El título es demasiado largo (máx. 120).');
  if (!isValidDate(m.date)) e.push('La fecha no es válida.');
  if (m.time !== null && m.time !== undefined && m.time !== '' && !isValidTime(m.time)) e.push('La hora no es válida.');
  if (m.endTime) {
    if (!isValidTime(m.endTime)) e.push('La hora de fin no es válida.');
    else if (!m.time) e.push('La hora de fin necesita una hora de inicio.');
    else if (isValidTime(m.time) && m.endTime <= m.time) e.push('El fin debe ser posterior al inicio.');
  }
  if (isStr(m.place) && m.place.length > 80) e.push('El lugar es demasiado largo (máx. 80).');
  if (isStr(m.notes) && m.notes.length > 500) e.push('Las notas son demasiado largas (máx. 500).');
  if (!STATUSES.includes(m.status)) e.push('Elige el estado.');
  if (m.subjectId !== null && m.subjectId !== undefined && !isNonEmpty(m.subjectId)) e.push('La asignatura no es válida.');
  if (!isNum(m.weight) || m.weight < 0 || m.weight > 100) e.push('El peso debe estar entre 0 y 100.');
  if (m.grade !== null && m.grade !== undefined && (!isNum(m.grade) || m.grade < 0 || m.grade > 10)) {
    e.push('La nota debe estar entre 0 y 10.');
  }
  if (!Array.isArray(m.checklist)) e.push('La checklist no es válida.');
  else if (m.checklist.some((i) => !isValidId(i.id) || !isStr(i.text) || typeof i.done !== 'boolean')) {
    e.push('La checklist contiene elementos no válidos.');
  }
  return e;
}

// ---------- Actividad recurrente ----------
export function normalizeActivity(a) {
  const weekdays = Array.isArray(a.weekdays) ? [...new Set(a.weekdays.map(Number))].sort((x, y) => x - y) : [];
  return {
    id: a.id,
    title: trimOr(a.title),
    categoryId: a.categoryId,
    weekdays,
    start: a.start,
    end: a.end,
    room: trimOr(a.room),
  };
}

export function validateActivity(a) {
  const e = [];
  if (!isNonEmpty(a.id)) e.push('Falta el identificador de la actividad.');
  else if (!isValidId(a.id)) e.push('El identificador no es válido.');
  if (!isNonEmpty(a.title)) e.push('Escribe un título.');
  else if (a.title.length > 80) e.push('El título es demasiado largo (máx. 80).');
  if (!isNonEmpty(a.categoryId)) e.push('Elige una categoría.');
  if (!Array.isArray(a.weekdays) || a.weekdays.length === 0 || a.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    e.push('Elige al menos un día.');
  }
  if (!isValidTime(a.start)) e.push('La hora de inicio no es válida.');
  if (!isValidTime(a.end)) e.push('La hora de fin no es válida.');
  if (isValidTime(a.start) && isValidTime(a.end) && a.start >= a.end) e.push('El fin debe ser posterior al inicio.');
  if (isStr(a.room) && a.room.length > 60) e.push('El lugar es demasiado largo (máx. 60).');
  return e;
}

// ---------- Categoría ----------
export function normalizeCategory(c) {
  return {
    id: c.id,
    name: trimOr(c.name),
    icon: c.icon,
    color: Number(c.color),
    emphasis: c.emphasis,
    graded: Boolean(c.graded),
    order: Number.isInteger(c.order) ? c.order : 0,
  };
}

export function validateCategory(c) {
  const e = [];
  if (!isNonEmpty(c.id)) e.push('Falta el identificador de la categoría.');
  else if (!isValidId(c.id)) e.push('El identificador no es válido.');
  if (!isNonEmpty(c.name)) e.push('Escribe el nombre.');
  else if (c.name.length > 40) e.push('El nombre es demasiado largo (máx. 40).');
  if (!CATEGORY_ICONS.includes(c.icon)) e.push('Elige un icono.');
  if (!CATEGORY_COLORS.includes(c.color)) e.push('Elige un color.');
  if (!EMPHASES.includes(c.emphasis)) e.push('Elige la prioridad.');
  if (typeof c.graded !== 'boolean') e.push('El campo de calificación no es válido.');
  if (!Number.isInteger(c.order) || c.order < 0) e.push('El orden no es válido.');
  return e;
}

// ---------- Gimnasio ----------
export function validateGymDay(g) {
  const e = [];
  if (!Number.isInteger(g.weekday) || g.weekday < 1 || g.weekday > 7) e.push('Día de la semana no válido en la rutina.');
  if (!isStr(g.name)) e.push('El nombre de la sesión no es válido.');
  if (typeof g.rest !== 'boolean') e.push('El campo de descanso no es válido.');
  if (g.rest === false) {
    if (!isNonEmpty(g.name)) e.push('Escribe el nombre de la sesión.');
    if (!isValidTime(g.time)) e.push('La hora de la sesión no es válida.');
  }
  return e;
}

export function validateGymLog(g) {
  return isValidDate(g.date) && g.done === true ? [] : ['Registro de gimnasio no válido.'];
}

// ---------- Preferencias ----------
export function validatePrefs(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['Las preferencias no son válidas.'];
  if (!THEMES.includes(p.theme)) e.push('Tema no válido.');
  if (!TERMS.includes(p.activeTerm)) e.push('Cuatrimestre activo no válido.');
  if (!isStr(p.gymUrl) || (p.gymUrl !== '' && !isValidUrl(p.gymUrl))) e.push('La URL del gimnasio no es válida.');
  if (!Array.isArray(p.targets) || p.targets.length !== 2 || p.targets.some((t) => !isNum(t) || t < 0 || t > 10)) {
    e.push('Los objetivos de nota no son válidos.');
  }
  return e;
}
