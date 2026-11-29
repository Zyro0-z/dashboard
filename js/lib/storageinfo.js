// Textos y estados de «Almacenamiento» y «Última copia» en Ajustes → Datos (CC-026). Lógica pura.

import { diffDays } from './dates.js';

export const BACKUP_STALE_DAYS = 30;

/** @param {boolean|null} persisted resultado de navigator.storage.persisted()/persist(); null = no se sabe */
export function persistenceInfo(persisted) {
  if (persisted === true) return { state: 'persisted', label: 'Protegido' };
  if (persisted === false) return { state: 'best-effort', label: 'Sin proteger' };
  return { state: 'unknown', label: 'Desconocido' };
}

/**
 * @param {string|null} lastStamp 'YYYY-MM-DDTHH:mm' de la última exportación de backup, o null
 * @param {string} today 'YYYY-MM-DD'
 */
export function backupInfo(lastStamp, today, staleDays = BACKUP_STALE_DAYS) {
  const date = typeof lastStamp === 'string' ? lastStamp.slice(0, 10) : null;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { state: 'none', label: 'Nunca', date: null };
  const age = diffDays(date, today);
  return { state: staleDays > 0 && age > staleDays ? 'old' : 'ok', label: date, date };
}

/**
 * Aviso de copia de seguridad (CC-047). Se muestra si hay datos, el aviso está activo (`backupDays` > 0), hace más de
 * `backupDays` días de la última exportación (o nunca se exportó) y no se descartó hoy.
 * @returns {{show:boolean, days:number|null}} días desde la última copia (null = nunca)
 */
export function backupReminder({ lastStamp, backupDays, today, dismissedDate = null, hasData }) {
  if (!hasData || !backupDays || backupDays <= 0) return { show: false, days: null };
  const date = typeof lastStamp === 'string' && /^\d{4}-\d{2}-\d{2}/.test(lastStamp) ? lastStamp.slice(0, 10) : null;
  const days = date ? diffDays(date, today) : null;
  const overdue = days === null || days > backupDays;
  return { show: overdue && dismissedDate !== today, days };
}
