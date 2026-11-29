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

const defaultClock = createClock({ search: typeof location !== 'undefined' ? location.search : '' });

export const now = defaultClock.now;
export const isSimulated = defaultClock.isSimulated;
export const utcStamp = defaultClock.utcStamp;
export const nowMs = defaultClock.nowMs;
