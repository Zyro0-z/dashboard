// Reloj único de la app. TODA la app usa now(); nunca `new Date()` directamente
// (este módulo es la única excepción).
//
// Si la URL lleva ?now=YYYY-MM-DDTHH:mm el reloj queda CONGELADO en ese instante
// (útil para previsualizar estados con capturas estables).

import { formatDate, isValidDate, isValidTime, timeToMinutes } from './dates.js';

const pad = (n) => String(n).padStart(2, '0');

function realNow() {
  const d = new Date();
  return {
    date: formatDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }),
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

const realMs = () => Date.now();

function realUtcStamp() {
  const d = new Date();
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** Extrae {date,time} de '?now=YYYY-MM-DDTHH:mm'. Devuelve null si no hay o no es válido. */
export function parseSimulated(search) {
  if (!search) return null;
  const raw = new URLSearchParams(search).get('now');
  if (!raw) return null;
  const [date, time] = raw.split('T');
  if (isValidDate(date) && isValidTime(time)) return { date, time };
  return null;
}

export function createClock({ search = '', real = realNow, realStamp = realUtcStamp, realEpochMs = realMs } = {}) {
  const simulated = parseSimulated(search);
  return {
    isSimulated: () => simulated !== null,
    /** {date:'YYYY-MM-DD', time:'HH:mm', minutes:number} */
    now() {
      const base = simulated ?? real();
      return { date: base.date, time: base.time, minutes: timeToMinutes(base.time) };
    },
    /**
     * Epoch en milisegundos para `updatedAt`/`deletedAt` (sincronización). SIEMPRE es el tiempo real, también con
     * ?now=: ese parámetro solo congela lo que se VE (fechas, horas, cuentas atrás). Sellar con un instante simulado
     * dejaría registros «del futuro» que ganarían a las ediciones de otros dispositivos y purgaría tombstones de más.
     */
    nowMs() {
      return realEpochMs();
    },
    /** Sello UTC para DTSTAMP de .ics ('YYYYMMDDTHHmmssZ'). */
    utcStamp() {
      if (simulated) return `${simulated.date.replaceAll('-', '')}T${simulated.time.replace(':', '')}00Z`;
      return realStamp();
    },
  };
}

/** Fecha local 'YYYY-MM-DD' de un instante en epoch ms (para mostrar cuándo se borró algo). */
export function dateOfMs(ms) {
  const d = new Date(ms);
  return formatDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Fecha y hora locales del dispositivo de un instante (epoch ms): { date: 'YYYY-MM-DD', time: 'HH:MM' }. */
export function localOfMs(ms) {
  const d = new Date(ms);
  return { date: formatDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }), time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}

/** Fecha y hora «de pared» UTC de un instante (cálculo con zonas, sin depender de la del dispositivo). */
export function utcWallOfMs(ms) {
  const d = new Date(ms);
  return { date: formatDate({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }), time: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}` };
}

/** Minutos al este de UTC de una zona IANA en un instante; null si la zona no existe. */
export function zoneOffsetMinutes(tz, ms) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ms));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    return Math.round((Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - ms) / 60_000);
  } catch {
    return null;
  }
}

const defaultClock = createClock({ search: typeof location !== 'undefined' ? location.search : '' });

export const now = defaultClock.now;
export const isSimulated = defaultClock.isSimulated;
export const utcStamp = defaultClock.utcStamp;
export const nowMs = defaultClock.nowMs;
