// Vista semanal (lógica pura): rejilla de horas con bloques proporcionales y carriles para los solapes.
//
// Un bloque se coloca con tres números que el CSS convierte en posición: `start` (minutos desde el inicio de la rejilla),
// `span` (duración en minutos) y, si se solapa con otros, `lane`/`lanes` (carril y número de carriles del grupo).

import { addDays, capitalize, formatShortDate, isoWeekday, monthName, parseDate, weekdayName } from './dates.js';

/** Rejilla por defecto (horas) y duración mínima visible de un bloque sin duración (min). */
export const DEFAULT_GRID = { startHour: 7, endHour: 22 };
export const MIN_SPAN = 30;
const DAY_MIN = 1440;

/** Lunes a domingo de la semana de `date`. */
export function weekDates(date) {
  const monday = addDays(date, -(isoWeekday(date) - 1));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export const stepWeek = (date, direction) => addDays(date, 7 * direction);

/** «30 nov – 6 dic 2026» (o «30 nov 2026 – 3 ene 2027» si cruza de año). */
export function weekTitle(date) {
  const days = weekDates(date);
  const a = parseDate(days[0]);
  const b = parseDate(days[6]);
  const first = a.y === b.y ? formatShortDate(days[0]) : `${formatShortDate(days[0])} ${a.y}`;
  return `${first} – ${formatShortDate(days[6])} ${b.y}`;
}

/** Inicial del día en la cabecera («L», «M», «X»…) y nombre largo. */
export const weekdayInitial = (date) => 'LMXJVSD'[isoWeekday(date) - 1];
export const weekdayLabel = (date) => capitalize(weekdayName(isoWeekday(date)));
export { monthName };

/** Duración mostrada de un elemento con hora: la real o `MIN_SPAN`; nunca pasa de medianoche. */
export function spanOf(item) {
  const raw = item.endMin - item.startMin;
  const span = raw >= MIN_SPAN ? raw : MIN_SPAN;
  return Math.max(1, Math.min(span, DAY_MIN - item.startMin));
}

/**
 * Rango de la rejilla en minutos: el de `base` ampliado a horas enteras para que quepan todos los elementos con hora.
 * @param {{startMin:number}[]} timed elementos con hora (de toda la semana)
 * @returns {{startMin:number, endMin:number, minutes:number, hours:number[]}} `hours` = hora de cada línea (inicio de cada hora)
 */
export function gridRange(timed, base = DEFAULT_GRID) {
  let startMin = base.startHour * 60;
  let endMin = base.endHour * 60;
  for (const item of timed) {
    startMin = Math.min(startMin, Math.floor(item.startMin / 60) * 60);
    endMin = Math.max(endMin, Math.ceil((item.startMin + spanOf(item)) / 60) * 60);
  }
  startMin = Math.max(0, startMin);
  endMin = Math.min(DAY_MIN, endMin);
  const hours = [];
  for (let m = startMin; m < endMin; m += 60) hours.push(m / 60);
  return { startMin, endMin, minutes: endMin - startMin, hours };
}

/**
 * Carriles de bloques que se solapan: agrupa los que se tocan (transitivamente) y reparte cada grupo en columnas.
 * @param {{start:number, span:number}[]} blocks
 * @returns {{lane:number, lanes:number}[]} en el mismo orden que la entrada
 */
export function assignLanes(blocks) {
  const order = blocks.map((b, i) => i).sort((x, y) => blocks[x].start - blocks[y].start || blocks[y].span - blocks[x].span || x - y);
  const result = new Array(blocks.length);
  let cluster = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const laneEnds = [];
    for (const i of cluster) {
      const b = blocks[i];
      let lane = laneEnds.findIndex((end) => end <= b.start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = b.start + b.span;
      result[i] = { lane, lanes: 0 };
    }
    for (const i of cluster) result[i].lanes = laneEnds.length;
    cluster = [];
    clusterEnd = -Infinity;
  };
  for (const i of order) {
    const b = blocks[i];
    if (cluster.length && b.start >= clusterEnd) flush();
    cluster.push(i);
    clusterEnd = Math.max(clusterEnd, b.start + b.span);
  }
  if (cluster.length) flush();
  return result;
}

/**
 * Un día de la semana: los elementos sin hora (todo el día) aparte y los demás como bloques posicionados.
 * @param {object[]} items salida de buildDay().items (ya sin el marcador «ahora» o con él: se ignora)
 * @param {{startMin:number, endMin:number}} grid
 * @returns {{allDay:object[], blocks:{item:object, start:number, span:number, lane:number, lanes:number}[]}}
 */
export function layoutDay(items, grid) {
  const real = items.filter((i) => i.kind !== 'now');
  const allDay = real.filter((i) => i.allDay);
  const timed = real.filter((i) => !i.allDay);
  const blocks = timed.map((item) => {
    const start = Math.max(0, item.startMin - grid.startMin);
    const span = Math.min(spanOf(item), grid.minutes - start);
    return { item, start, span };
  });
  const lanes = assignLanes(blocks);
  return { allDay, blocks: blocks.map((b, i) => ({ ...b, ...lanes[i] })) };
}

/** Minutos desde el inicio de la rejilla hasta «ahora» si `date` es hoy y cae dentro; si no, null. */
export function nowOffset(now, date, grid) {
  if (date !== now.date) return null;
  if (now.minutes < grid.startMin || now.minutes > grid.endMin) return null;
  return now.minutes - grid.startMin;
}

/**
 * Semana completa lista para pintar.
 * @param {string} date cualquier día de la semana
 * @param {(date:string)=>{holiday:object|null, items:object[]}} dayOf
 */
export function buildWeek(date, dayOf, now) {
  const dates = weekDates(date);
  const days = dates.map((d) => ({ date: d, ...dayOf(d) }));
  const grid = gridRange(days.flatMap((d) => d.items.filter((i) => i.kind !== 'now' && !i.allDay)));
  return {
    dates,
    grid,
    days: days.map((d) => {
      const { allDay, blocks } = layoutDay(d.items, grid);
      const count = allDay.length + blocks.length;
      return { date: d.date, holiday: d.holiday, allDay, blocks, count, now: nowOffset(now, d.date, grid) };
    }),
  };
}
