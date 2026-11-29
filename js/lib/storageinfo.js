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
export function backupInfo(lastStamp, today) {
  const date = typeof lastStamp === 'string' ? lastStamp.slice(0, 10) : null;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { state: 'none', label: 'Nunca', date: null };
  const age = diffDays(date, today);
  return { state: age > BACKUP_STALE_DAYS ? 'old' : 'ok', label: date, date };
}
