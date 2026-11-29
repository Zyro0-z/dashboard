// Composición del timeline de un día (lógica pura).
//
// Cada elemento: { kind: 'class'|'gym'|'milestone', state, phase, startMin, endMin, allDay, ... }
//   state: past | current | upcoming | cancelled | moved | holiday | done
//   phase: past | current | upcoming  (siempre presente, independiente del estado)
// Además, si la fecha es hoy, se inserta { kind: 'now', time, minutes } en su posición cronológica.

import { addDays, timeToMinutes } from './dates.js';
import { GYM_DURATION_MIN } from './constants.js';

const KIND_ORDER = { class: 0, gym: 1, milestone: 2 };

function phaseOf(date, now, startMin, endMin) {
  if (date < now.date) return 'past';
  if (date > now.date) return 'upcoming';
  if (now.minutes >= endMin) return 'past';
  if (now.minutes >= startMin) return 'current';
  return 'upcoming';
}

/**
 * @param {object} p
 * @param {string} p.date
 * @param {{date,time,minutes}} p.now
 * @param {object[]} p.classes  salida de resolveDay().classes
 * @param {object|null} p.gym   salida de gymForDate()
 * @param {object[]} p.milestones hitos de esa fecha
 */
export function buildDayTimeline({ date, now, classes = [], gym = null, milestones = [] }) {
  const items = [];

  for (const c of classes) {
    const startMin = timeToMinutes(c.start);
    const endMin = timeToMinutes(c.end);
    const phase = phaseOf(date, now, startMin, endMin);
    items.push({
      kind: 'class',
      id: `class:${c.blockId}`,
      date,
      startMin,
      endMin,
      allDay: false,
      phase,
      state: c.state === 'normal' ? phase : c.state,
      ref: c,
    });
  }

  if (gym) {
    const startMin = timeToMinutes(gym.time);
    const endMin = Math.min(1439, startMin + GYM_DURATION_MIN);
    const phase = phaseOf(date, now, startMin, endMin);
    items.push({
      kind: 'gym',
      id: `gym:${date}`,
      date,
      startMin,
      endMin,
      allDay: false,
      phase,
      state: gym.done ? 'done' : phase,
      ref: gym,
    });
  }

  for (const m of milestones) {
    const allDay = !m.time;
    const startMin = allDay ? -1 : timeToMinutes(m.time);
    const phase = allDay
      ? date < now.date
        ? 'past'
        : 'upcoming'
      : phaseOf(date, now, startMin, startMin);
    items.push({
      kind: 'milestone',
      id: `milestone:${m.id}`,
      date,
      startMin,
      endMin: startMin,
      allDay,
      phase,
      state: m.status === 'done' ? 'done' : phase,
      ref: m,
    });
  }

  items.sort(
    (a, b) => a.startMin - b.startMin || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.endMin - b.endMin || a.id.localeCompare(b.id),
  );

  if (date === now.date) {
    const marker = { kind: 'now', time: now.time, minutes: now.minutes };
    const index = items.findIndex((i) => i.startMin > now.minutes);
    if (index === -1) items.push(marker);
    else items.splice(index, 0, marker);
  }

  return items;
}

function isUpcomingActivity(item) {
  if (item.kind === 'now' || item.allDay) return false;
  if (item.kind === 'class') return item.state !== 'cancelled' && item.state !== 'holiday';
  if (item.kind === 'gym') return item.state !== 'done';
  return item.state !== 'done';
}

/**
 * Siguiente actividad (en curso o próxima), buscando hasta `horizonDays` días hacia delante.
 * @param {{now: object, getItems: (date:string)=>object[], horizonDays?: number}} p
 * @returns {{item, date, current: boolean, minutes: number}|null}
 *   minutes: si está en curso, minutos hasta que termina; si no, hasta que empieza.
 */
export function findNext({ now, getItems, horizonDays = 7 }) {
  for (let offset = 0; offset <= horizonDays; offset++) {
    const date = addDays(now.date, offset);
    const items = getItems(date).filter(isUpcomingActivity);
    const item = items.find((i) => (offset === 0 ? i.phase === 'current' || i.phase === 'upcoming' : true));
    if (!item) continue;
    if (item.phase === 'current' && offset === 0) {
      return { item, date, current: true, minutes: item.endMin - now.minutes };
    }
    return { item, date, current: false, minutes: offset * 1440 + item.startMin - now.minutes };
  }
  return null;
}
