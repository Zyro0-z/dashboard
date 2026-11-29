// Almacenamiento persistente: se pide al arrancar y se recuerda el resultado para mostrarlo en Ajustes (CC-026).
// iOS decide por heurística (p. ej. app añadida a la pantalla de inicio); por defecto el origen es «best effort».

let persisted = null;
const listeners = new Set();

const set = (value) => {
  if (value === persisted) return;
  persisted = value;
  for (const fn of listeners) fn(persisted);
};

/** Pide (si hace falta) el almacenamiento persistente. Nunca lanza. */
export async function ensurePersistence(storage = globalThis.navigator?.storage) {
  try {
    if (typeof storage?.persisted !== 'function') return persisted;
    if (await storage.persisted()) {
      set(true);
    } else if (typeof storage.persist === 'function') {
      set(Boolean(await storage.persist()));
    } else {
      set(false);
    }
  } catch {
    /* sin Storage API: se queda en «desconocido» */
  }
  return persisted;
}

export const getPersistence = () => persisted;

/** Avisa cuando cambia el resultado. Devuelve la función para darse de baja. */
export function onPersistence(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Solo tests. */
export function resetPersistence() {
  persisted = null;
  listeners.clear();
}
