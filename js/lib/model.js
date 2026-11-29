// Normalización y validación de entidades (lógica pura). Cada validate* devuelve string[] de errores.

import {
  CLASS_TYPES, EXCEPTION_KINDS, MILESTONE_TYPES, STATUSES, SUBJECT_COLORS, TERMS, THEMES,
} from './constants.js';
import { isValidDate, isValidTime } from './dates.js';

const isStr = (v) => typeof v === 'string';
const isNonEmpty = (v) => isStr(v) && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const trimOr = (v, fallback = '') => (isStr(v) ? v.trim() : fallback);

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
    room: x.kind === 'move' ? trimOr(x.room) : '',
    start: x.kind === 'move' ? x.start || '' : '',
    end: x.kind === 'move' ? x.end || '' : '',
    label: trimOr(x.label),
  };
}

export function validateException(x) {
  const e = [];
  if (!isNonEmpty(x.id)) e.push('Falta el identificador de la excepción.');
  if (!isValidDate(x.date)) e.push('La fecha no es válida.');
  if (!EXCEPTION_KINDS.includes(x.kind)) e.push('Elige el tipo de excepción.');
  if ((x.kind === 'cancel' || x.kind === 'move') && !isNonEmpty(x.blockId)) e.push('Elige la clase afectada.');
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

// ---------- Hito ----------
export function normalizeChecklistItem(i) {
  return { id: i.id, text: trimOr(i.text), done: Boolean(i.done) };
}

export function normalizeMilestone(m) {
  return {
    id: m.id,
    subjectId: m.subjectId,
    type: m.type,
    title: trimOr(m.title),
    date: m.date,
    time: m.time ? m.time : null,
    status: m.status,
    weight: isNum(m.weight) ? m.weight : 0,
    grade: isNum(m.grade) ? m.grade : null,
    checklist: Array.isArray(m.checklist) ? m.checklist.map(normalizeChecklistItem).filter((i) => i.text !== '') : [],
  };
}

export function validateMilestone(m) {
  const e = [];
  if (!isNonEmpty(m.id)) e.push('Falta el identificador del hito.');
  if (!isNonEmpty(m.subjectId)) e.push('Elige la asignatura.');
  if (!MILESTONE_TYPES.includes(m.type)) e.push('Elige el tipo de hito.');
  if (!isNonEmpty(m.title)) e.push('Escribe un título.');
  else if (m.title.length > 120) e.push('El título es demasiado largo (máx. 120).');
  if (!isValidDate(m.date)) e.push('La fecha no es válida.');
  if (m.time !== null && m.time !== undefined && m.time !== '' && !isValidTime(m.time)) e.push('La hora no es válida.');
  if (!STATUSES.includes(m.status)) e.push('Elige el estado.');
  if (!isNum(m.weight) || m.weight < 0 || m.weight > 100) e.push('El peso debe estar entre 0 y 100.');
  if (m.grade !== null && m.grade !== undefined && (!isNum(m.grade) || m.grade < 0 || m.grade > 10)) {
    e.push('La nota debe estar entre 0 y 10.');
  }
  if (!Array.isArray(m.checklist)) e.push('La checklist no es válida.');
  else if (m.checklist.some((i) => !isNonEmpty(i.id) || !isStr(i.text) || typeof i.done !== 'boolean')) {
    e.push('La checklist contiene elementos no válidos.');
  }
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
