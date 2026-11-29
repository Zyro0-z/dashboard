// Preferencias rápidas en localStorage (tema, cuatrimestre activo, URL del gimnasio, objetivos de nota).

import { ALARM_OPTIONS, BACKUP_DAYS_OPTIONS, DEFAULT_PREFS, TERMS, THEME_MODES } from '../lib/constants.js';
import { nowMs } from '../lib/clock.js';
import { isValidUrl } from '../lib/model.js';

const PREFIX = 'dashboard.';

function read(key) {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, value);
  } catch {
    /* almacenamiento no disponible: la preferencia vive solo en memoria */
  }
}

export function loadPrefs() {
  const theme = read('theme');
  const term = read('activeTerm');
  const gymUrl = read('gymUrl');
  let targets = DEFAULT_PREFS.targets;
  try {
    const parsed = JSON.parse(read('targets') ?? 'null');
    if (Array.isArray(parsed) && parsed.length === 2 && parsed.every((t) => typeof t === 'number' && t >= 0 && t <= 10)) {
      targets = parsed;
    }
  } catch {
    /* valores por defecto */
  }
  const numeric = (key, options, fallback) => {
    const raw = read(key);
    const n = raw === null ? NaN : Number(raw);
    return options.includes(n) ? n : fallback;
  };
  return {
    alarmMin: numeric('alarmMin', ALARM_OPTIONS, DEFAULT_PREFS.alarmMin),
    backupDays: numeric('backupDays', BACKUP_DAYS_OPTIONS, DEFAULT_PREFS.backupDays),
    theme: THEME_MODES.includes(theme) ? theme : DEFAULT_PREFS.theme,
    activeTerm: TERMS.includes(term) ? term : DEFAULT_PREFS.activeTerm,
    gymUrl: gymUrl && isValidUrl(gymUrl) ? gymUrl : '',
    targets,
  };
}

export function savePref(key, value) {
  write(key, key === 'targets' ? JSON.stringify(value) : value === '' ? null : String(value));
  if (key === 'gymUrl') write('gymUrlUpdatedAt', String(Math.max(nowMs(), gymUrlStamp() + 1))); // se sincroniza (LWW)
}

/** Instante (ms) del último cambio local de la URL del gimnasio; 0 si nunca se tocó. */
export function gymUrlStamp() {
  const n = Number(read('gymUrlUpdatedAt'));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Escribe la URL tal como llega de la nube, conservando su sello (sin estamparla de nuevo). */
export function writeGymUrlFromRemote(value, updatedAt) {
  write('gymUrl', value === '' ? null : value);
  write('gymUrlUpdatedAt', String(updatedAt));
}

export function savePrefs(prefs) {
  for (const key of Object.keys(DEFAULT_PREFS)) if (key in prefs) savePref(key, prefs[key]);
}

/** Fecha-hora ('YYYY-MM-DDTHH:mm') de la última copia exportada en este dispositivo, o null. No se sincroniza ni entra en backups. */
export function loadLastBackup() {
  const value = read('lastBackup');
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value : null;
}

export function saveLastBackup(stamp) {
  write('lastBackup', stamp);
}

/** Fecha ('YYYY-MM-DD') en que se descartó el aviso de copia de seguridad, o null. Solo en este dispositivo. */
export function loadBackupDismissed() {
  const value = read('backupDismissed');
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function saveBackupDismissed(date) {
  write('backupDismissed', date);
}
