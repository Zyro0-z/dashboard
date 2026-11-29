// Estadísticas (datos, sin visualización): asistencia por asignatura y evolución de las notas. Funciones puras.

import { addDays, diffDays } from './dates.js';
import { attendanceKey } from './model.js';
import { isActiveClass, resolveDay } from './schedule.js';

const MAX_RANGE_DAYS = 400;

/** Siguiente valor al pulsar: sin marcar → asistí → falté → sin marcar. */
export const nextAttendance = (current) => (current === undefined || current === null ? true : current === true ? false : null);

/** Mapa clave → attended (solo registros vivos). */
export function attendanceMap(attendance) {
  return new Map(attendance.filter((a) => typeof a.deletedAt !== 'number').map((a) => [a.key, a.attended]));
}

/**
 * Asistencia por asignatura en [from, min(to, today)]. «Dadas» = clases que tocaron (no canceladas ni en festivo, con las
 * clases movidas contadas en su día). `rate` = asistidas / marcadas (null si no hay ninguna marcada).
 * @returns {{subjectId:string, held:number, attended:number, absent:number, unmarked:number, rate:number|null}[]}
 */
export function attendanceReport({ subjects, blocks, exceptions = [], attendance, from, to, today }) {
  const end = to < today ? to : today;
  const marks = attendanceMap(attendance);
  const rows = new Map(subjects.map((s) => [s.id, { subjectId: s.id, held: 0, attended: 0, absent: 0, unmarked: 0, rate: null }]));
  if (end < from) return [...rows.values()];
  const days = Math.min(diffDays(from, end), MAX_RANGE_DAYS);
  for (let i = 0; i <= days; i++) {
    const date = addDays(from, i);
    const day = resolveDay(date, { blocks, exceptions });
    for (const c of day.classes) {
      const row = rows.get(c.subjectId);
      if (!row || !isActiveClass(c)) continue;
      row.held += 1;
      const mark = marks.get(attendanceKey(c.blockId, date));
      if (mark === true) row.attended += 1;
      else if (mark === false) row.absent += 1;
      else row.unmarked += 1;
    }
  }
  for (const row of rows.values()) {
    const marked = row.attended + row.absent;
    row.rate = marked ? row.attended / marked : null;
  }
  return [...rows.values()];
}

/** Totales de asistencia de TODAS las marcas guardadas (sin mirar el horario): por asignatura. */
export function attendanceTotals(attendance) {
  const out = new Map();
  for (const a of attendance) {
    if (typeof a.deletedAt === 'number') continue;
    const row = out.get(a.subjectId) ?? { subjectId: a.subjectId, attended: 0, absent: 0, rate: null };
    if (a.attended) row.attended += 1;
    else row.absent += 1;
    out.set(a.subjectId, row);
  }
  for (const row of out.values()) row.rate = row.attended / (row.attended + row.absent);
  return [...out.values()];
}

const graded = (e) => typeof e.grade === 'number' && Number.isFinite(e.grade) && e.date;
const weightOf = (e) => (typeof e.weight === 'number' && Number.isFinite(e.weight) ? e.weight : 0);

/**
 * Evolución de las notas de una asignatura: un punto por evento calificado, en orden de fecha, con la nota acumulada
 * (Σ peso·nota / 100) y la media ponderada hasta ese punto (Σ peso·nota / Σ peso; la media simple si ningún peso).
 * @returns {{eventId:string, date:string, title:string, grade:number, weight:number, accumulated:number, average:number}[]}
 */
export function gradeEvolution(events) {
  const list = events.filter(graded).sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
  let accumulated = 0;
  let weightSum = 0;
  let gradeSum = 0;
  return list.map((e, index) => {
    const w = weightOf(e);
    accumulated += (w * e.grade) / 100;
    weightSum += w;
    gradeSum += w * e.grade;
    const average = weightSum > 0 ? gradeSum / weightSum : (list.slice(0, index + 1).reduce((s, x) => s + x.grade, 0)) / (index + 1);
    return { eventId: e.id, date: e.date, title: e.title, grade: e.grade, weight: w, accumulated, average };
  });
}

/** Evolución de cada asignatura (solo las que tienen notas): { subjectId, points }. */
export function gradeEvolutionBySubject(events, subjects) {
  return subjects
    .map((s) => ({ subjectId: s.id, points: gradeEvolution(events.filter((e) => e.subjectId === s.id)) }))
    .filter((s) => s.points.length > 0);
}
