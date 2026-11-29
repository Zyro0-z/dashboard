// Eventos recurrentes, de varios días y sin fecha (lógica pura).
//
// Un evento guarda UNA vez su fecha, `endDate` (opcional) y `repeat` ({freq, every, until}). Las ocurrencias NO se
// guardan: se calculan aquí a partir de la fecha ancla (aritmética civil: el 31 de enero mensual cae el 28 de febrero y
// vuelve al 31 en marzo, siempre contado desde la ancla). Las excepciones por ocurrencia (`exceptions` con `eventId`;
// `date` = fecha ORIGINAL de la ocurrencia) la cancelan (`cancel`), la mueven (`move`) o la marcan hecha (`done`).
//
// Una «instancia» es el evento con los datos de UNA ocurrencia (date/endDate/time/endTime/place/status ya aplicados).
// Los eventos que no se repiten son su propia instancia (sin `occurrence`). Las demás llevan
// `occurrence: { base, baseDate, recurring, moved }`; `base` es el registro real (el que se edita).
//
// Un «tramo» (`eventViewsOn`) es lo que ocupa una instancia en un día concreto: un evento de varios días se ve en cada día
// (`span`: single|start|middle|end, `spanIndex`/`spanTotal`); el último día de uno nocturno empieza a las 00:00.

import { addDays, addMonths, diffDays, parseDate } from './dates.js';

const MAX_ITERATIONS = 6000;
const MAX_HORIZON_DAYS = 366 * 5;

export const isUndated = (event) => event.date === null || event.date === undefined;
export const isRecurring = (event) => !isUndated(event) && Boolean(event.repeat);
/** Días que dura de más (0 = un solo día). */
export const spanDays = (event) => (!isUndated(event) && event.endDate ? Math.max(0, diffDays(event.date, event.endDate)) : 0);
export const lastDate = (event) => (isUndated(event) ? null : event.endDate && event.endDate >= event.date ? event.endDate : event.date);
/** El registro real que se edita, sea el evento o una instancia suya. */
export const baseOf = (event) => event.occurrence?.base ?? event;

/** k-ésima ocurrencia desde la fecha ancla. */
export function nthStart(event, k) {
  const { freq, every } = event.repeat;
  if (freq === 'weekly') return addDays(event.date, 7 * every * k);
  if (freq === 'monthly') return addMonths(event.date, every * k);
  return addMonths(event.date, 12 * every * k);
}

/** Primer k que puede tocar `from` (por debajo, sin pasarse; el bucle descarta el resto). */
function firstK(event, from, span) {
  const { freq, every } = event.repeat;
  const target = addDays(from, -span);
  if (target <= event.date) return 0;
  if (freq === 'weekly') return Math.max(0, Math.floor(diffDays(event.date, target) / (7 * every)) - 1);
  const a = parseDate(event.date);
  const b = parseDate(target);
  const months = (b.y - a.y) * 12 + (b.m - a.m);
  return Math.max(0, Math.floor(months / (freq === 'monthly' ? every : 12 * every)) - 1);
}

/** Fechas de inicio de las ocurrencias que tocan el intervalo [from, to] (incluye las que empezaron antes y siguen). */
export function occurrenceStarts(event, from, to) {
  if (isUndated(event)) return [];
  const span = spanDays(event);
  const touches = (start) => start <= to && addDays(start, span) >= from;
  if (!event.repeat) return touches(event.date) ? [event.date] : [];
  const out = [];
  const limit = event.repeat.until && event.repeat.until < to ? event.repeat.until : to;
  for (let k = firstK(event, from, span), i = 0; i < MAX_ITERATIONS; k++, i++) {
    const start = nthStart(event, k);
    if (start > limit) break;
    if (touches(start)) out.push(start);
  }
  return out;
}

/** ¿`date` es la fecha de inicio de una ocurrencia de este evento? */
export const isOccurrenceStart = (event, date) => occurrenceStarts(event, date, date).includes(date);

function exceptionsByEvent(exceptions) {
  const map = new Map();
  for (const x of exceptions) {
    if (!x.eventId) continue;
    if (!map.has(x.eventId)) map.set(x.eventId, []);
    map.get(x.eventId).push(x);
  }
  return map;
}

/** Instancia de una ocurrencia: base + excepciones aplicadas. null si está cancelada. */
function instanceOf(event, baseDate, own) {
  const forDate = own.filter((x) => x.date === baseDate);
  if (forDate.some((x) => x.kind === 'cancel')) return null;
  const move = forDate.find((x) => x.kind === 'move');
  const done = forDate.some((x) => x.kind === 'done');
  const span = spanDays(event);
  const date = move?.toDate || baseDate;
  const instance = {
    ...event,
    date,
    endDate: event.endDate ? addDays(date, span) : null,
    time: move?.start || event.time,
    endTime: move?.end || event.endTime,
    place: move?.room || event.place,
    status: done ? 'done' : event.status,
    occurrence: { base: event, baseDate, recurring: true, moved: Boolean(move), done },
  };
  // Una hora de inicio movida sin fin conserva el fin original solo si sigue siendo posterior.
  if (move?.start && !move.end && instance.endTime && instance.endTime <= instance.time && !instance.endDate) instance.endTime = null;
  return instance;
}

/**
 * Instancias de todos los eventos con fecha que tocan [from, to], ordenadas por inicio.
 * @param {object[]} events registros (vivos)
 * @param {object[]} exceptions excepciones (las de ocurrencias llevan `eventId`)
 */
export function expandEvents(events, exceptions, from, to) {
  const byEvent = exceptionsByEvent(exceptions);
  const out = [];
  for (const event of events) {
    if (isUndated(event)) continue;
    if (!event.repeat) {
      if (event.date <= to && lastDate(event) >= from) out.push(event);
      continue;
    }
    const own = byEvent.get(event.id) ?? [];
    const moved = new Set(own.filter((x) => x.kind === 'move' && x.toDate).map((x) => x.date));
    const seen = new Set();
    for (const start of occurrenceStarts(event, from, to)) {
      seen.add(start);
      if (moved.has(start)) continue; // se pinta donde la dejó la excepción
      const instance = instanceOf(event, start, own);
      if (instance) out.push(instance);
    }
    // Ocurrencias movidas cuyo origen cae fuera del intervalo pero cuyo destino no (o al revés).
    for (const x of own) {
      if (x.kind !== 'move' || !x.toDate || !isOccurrenceStart(event, x.date)) continue;
      const instance = instanceOf(event, x.date, own);
      if (instance && instance.date <= to && lastDate(instance) >= from) out.push(instance);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || String(a.id).localeCompare(String(b.id)));
}

/**
 * Lo que ocupa una instancia en `date` (o null si no la toca): copia con `time`/`endTime` del tramo y
 * `span` (single|start|middle|end), `spanIndex` (1…) y `spanTotal`.
 */
export function viewOn(instance, date) {
  const first = instance.date;
  const last = lastDate(instance);
  if (date < first || date > last) return null;
  const total = diffDays(first, last) + 1;
  if (total === 1) return { ...instance, span: 'single', spanIndex: 1, spanTotal: 1 };
  const spanIndex = diffDays(first, date) + 1;
  if (date === first) return { ...instance, endTime: null, span: 'start', spanIndex, spanTotal: total };
  if (date === last) {
    const timed = Boolean(instance.time && instance.endTime);
    return { ...instance, time: timed ? '00:00' : null, endTime: timed ? instance.endTime : null, span: 'end', spanIndex, spanTotal: total };
  }
  return { ...instance, time: null, endTime: null, span: 'middle', spanIndex, spanTotal: total };
}

/** Tramos de ese día de todos los eventos (recurrentes, de varios días y normales). */
export function eventViewsOn(date, events, exceptions = []) {
  return expandEvents(events, exceptions, date, date).map((instance) => viewOn(instance, date)).filter(Boolean);
}

/** Primera instancia pendiente (ni cancelada ni hecha) que termina en `from` o después. null si no hay. */
export function nextInstance(event, exceptions, from, horizonDays = MAX_HORIZON_DAYS) {
  const own = exceptions.filter((x) => x.eventId === event.id);
  const to = addDays(from, horizonDays);
  for (const instance of expandEvents([event], own, from, to)) if (instance.status !== 'done') return instance;
  return null;
}

/**
 * Lo que enseña «Próximos»: cada evento normal con fecha tal cual y, de cada recurrente, solo su próxima ocurrencia
 * pendiente. Los eventos sin fecha no entran (tienen su bandeja).
 */
export function radarInstances(events, exceptions, today) {
  const out = [];
  for (const event of events) {
    if (isUndated(event)) continue;
    if (!event.repeat) out.push(event);
    else {
      const next = nextInstance(event, exceptions, today);
      if (next) out.push(next);
    }
  }
  return out;
}

/** Eventos sin fecha (la «bandeja»), pendientes primero y por título. */
export function undatedEvents(events) {
  return events
    .filter(isUndated)
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

/** Instancias de un día (para alertas y calendario): igual que expandEvents sobre un solo día. */
export const instancesOn = (date, events, exceptions = []) => expandEvents(events, exceptions, date, date);
