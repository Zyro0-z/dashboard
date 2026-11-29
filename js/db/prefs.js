// Preferencias rápidas en localStorage (tema, cuatrimestre activo, URL del gimnasio, objetivos de nota).

import { DEFAULT_PREFS, TERMS, THEMES } from '../lib/constants.js';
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
  return {
    theme: THEMES.includes(theme) ? theme : DEFAULT_PREFS.theme,
    activeTerm: TERMS.includes(term) ? term : DEFAULT_PREFS.activeTerm,
    gymUrl: gymUrl && isValidUrl(gymUrl) ? gymUrl : '',
    targets,
  };
}

export function savePref(key, value) {
  write(key, key === 'targets' ? JSON.stringify(value) : value === '' ? null : String(value));
}

export function savePrefs(prefs) {
  for (const key of Object.keys(DEFAULT_PREFS)) if (key in prefs) savePref(key, prefs[key]);
}
