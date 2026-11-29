// Registro circular de errores (últimos MAX), para el Diagnóstico. Lógica pura: sin DOM.

export const MAX_ERRORS = 50;

const entries = [];
const listeners = new Set();

/** Texto corto y sin datos personales de un error cualquiera. */
export function describeError(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 300);
  if (typeof error === 'string') return error.slice(0, 300);
  try {
    return String(JSON.stringify(error)).slice(0, 300);
  } catch {
    return 'Error desconocido';
  }
}

/** Anota un error. `at` es el texto de hora local ya formateado (el reloj lo pone el llamante). */
export function logError(source, error, at = '') {
  entries.push({ source, message: describeError(error), at });
  if (entries.length > MAX_ERRORS) entries.splice(0, entries.length - MAX_ERRORS);
  for (const fn of listeners) fn();
}

export const getErrors = () => entries.map((e) => ({ ...e }));
export const clearErrors = () => {
  entries.length = 0;
  for (const fn of listeners) fn();
};
export function onErrorLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
