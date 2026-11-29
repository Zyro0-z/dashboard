// Geometría y niveles de las gráficas de Notas (AG-030, CC-046). Lógica pura: devuelve números, textos y trazados; el SVG
// lo construye ui/charts.js sin colores en línea (los colores y grosores son de CSS, por data-* y currentColor).

export const SPARK_W = 100;
export const SPARK_H = 30;
export const SPARK_PAD = 3;
export const MAX_GRADE = 10;
export const PASS_GRADE = 5;
export const ATTENDANCE_MIN = 0.8;

/** Porcentaje entero 0–100 de `value` sobre `max` (0 si no es calculable). */
export function percent(value, max) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / max) * 100)));
}

/** Nivel de una nota: low (< 5) · mid (< 7) · high. Sin nota: null. */
export function gradeLevel(grade) {
  if (typeof grade !== 'number' || !Number.isFinite(grade)) return null;
  return grade < PASS_GRADE ? 'low' : grade < 7 ? 'mid' : 'high';
}

/**
 * Barra de pesos de una asignatura: un tramo por evento (por orden de fecha) con su peso, y un último tramo libre con lo
 * que falta por planificar. Si los pesos pasan de 100, se escalan para que quepan.
 * @param {{id:string, date?:string|null, weight:number, grade:number|null}[]} events
 * @returns {{id:string|null, state:'graded'|'pending'|'free', level:string|null, x:number, width:number}[]}
 */
export function weightSegments(events) {
  const weightOf = (e) => (typeof e.weight === 'number' && Number.isFinite(e.weight) && e.weight > 0 ? e.weight : 0);
  const list = events
    .filter((e) => weightOf(e) > 0)
    .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')) || String(a.id).localeCompare(String(b.id)));
  const total = list.reduce((sum, e) => sum + weightOf(e), 0);
  const scale = total > 100 ? 100 / total : 1;
  const segments = [];
  let x = 0;
  for (const e of list) {
    const width = weightOf(e) * scale;
    const graded = typeof e.grade === 'number' && Number.isFinite(e.grade);
    segments.push({ id: e.id, state: graded ? 'graded' : 'pending', level: graded ? gradeLevel(e.grade) : null, x, width });
    x += width;
  }
  if (x < 100 - 1e-9) segments.push({ id: null, state: 'free', level: null, x, width: 100 - x });
  return segments;
}

/**
 * Puntos de la evolución de notas (una nota por punto, repartidos a lo ancho) y su trazado. `line` es la altura de la nota
 * de aprobado, para dibujarla como referencia.
 * @param {{eventId:string, grade:number}[]} evolution salida de stats.gradeEvolution
 */
export function sparkline(evolution) {
  const span = SPARK_H - 2 * SPARK_PAD;
  const yOf = (grade) => SPARK_PAD + (1 - Math.max(0, Math.min(MAX_GRADE, grade)) / MAX_GRADE) * span;
  const n = evolution.length;
  const points = evolution.map((p, i) => ({
    eventId: p.eventId,
    grade: p.grade,
    level: gradeLevel(p.grade),
    x: n === 1 ? SPARK_W / 2 : SPARK_PAD + (i / (n - 1)) * (SPARK_W - 2 * SPARK_PAD),
    y: yOf(p.grade),
  }));
  const round = (v) => Math.round(v * 100) / 100;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join(' ');
  return { points, path, line: round(yOf(PASS_GRADE)) };
}

/**
 * Resumen del cuatrimestre a partir de la calculadora de cada asignatura con notas.
 * `average` = media de las notas medias (acumulada / peso evaluado) de las asignaturas con peso evaluado.
 * `passed` = aprobar (5) ya conseguido · `risk` = aprobar ya no es posible · `open` = el resto.
 * @param {{accumulated:number, gradedWeight:number, targets:{target:number, state:string}[]}[]} rows
 */
export function termSummary(rows) {
  const averages = rows.filter((r) => r.gradedWeight > 0).map((r) => (r.accumulated * 100) / r.gradedWeight);
  const average = averages.length ? averages.reduce((s, v) => s + v, 0) / averages.length : null;
  let passed = 0;
  let risk = 0;
  for (const r of rows) {
    const pass = r.targets.find((t) => t.target === PASS_GRADE);
    if (pass?.state === 'achieved') passed += 1;
    else if (pass?.state === 'impossible') risk += 1;
  }
  return { count: rows.length, average, passed, risk, open: rows.length - passed - risk };
}

/** Asistencia por asignatura: ok (≥ 80 %) o low. `rate` null = sin marcas. */
export const attendanceLevel = (rate) => (rate === null || rate === undefined ? null : rate >= ATTENDANCE_MIN ? 'ok' : 'low');
