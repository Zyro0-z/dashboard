// Atajos de teclado (lógica pura): lista oficial y decisión de qué acción dispara cada pulsación.

/**
 * Lista oficial (la ayuda `?` la pinta tal cual). `keys` son las teclas a mostrar; `label` el texto de la fila.
 * `group`: general · navegacion · calendario.
 */
export const SHORTCUTS = [
  { action: 'new', keys: ['n'], label: 'Nuevo evento', group: 'general' },
  { action: 'search', keys: ['/'], label: 'Buscar', group: 'general' },
  { action: 'help', keys: ['?'], label: 'Atajos', group: 'general' },
  { action: 'escape', keys: ['Esc'], label: 'Cerrar', group: 'general' },
  { action: 'today', keys: ['t'], label: 'Hoy', group: 'navegacion' },
  { action: 'tab', keys: ['1', '2', '3', '4'], label: 'Pestañas', group: 'navegacion' },
  { action: 'day', keys: ['←', '→'], label: 'Día', group: 'calendario' },
  { action: 'day', keys: ['↑', '↓'], label: 'Semana', group: 'calendario' },
  { action: 'period', keys: ['Re Pág', 'Av Pág'], label: 'Mes o semana', group: 'calendario' },
  { action: 'calview', keys: ['m', 'w'], label: 'Mes y semana', group: 'calendario' },
];

export const TAB_KEYS = { 1: 'today', 2: 'calendar', 3: 'radar', 4: 'settings' };

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'time', 'datetime-local', 'month', 'week', '']);

/** ¿Se está escribiendo? `target` = { tagName, type, isContentEditable }. */
export function isTypingTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return TEXT_INPUT_TYPES.has(String(target.type ?? '').toLowerCase());
  return Boolean(target.isContentEditable);
}

/**
 * Acción de una pulsación, o null si no es un atajo.
 * @param {{key:string, ctrlKey?:boolean, metaKey?:boolean, altKey?:boolean}} event
 * @param {{typing?:boolean, sheetOpen?:boolean, view?:string, idle?:boolean}} ctx
 *   `idle`: el foco está en el cuerpo de la página (las flechas solo mueven el día entonces, para no robar el scroll ni la navegación de los controles).
 * @returns {{type:string, value?:string|number}|null}
 */
export function resolveShortcut(event, { typing = false, sheetOpen = false, view = 'today', idle = true } = {}) {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const { key } = event;
  if (typing) return null;
  if (key === '?') return { type: 'help' };
  if (sheetOpen) return null; // con un sheet abierto solo manda él (Escape lo gestiona sheets.js)
  if (key === 'Escape') return { type: 'escape' };
  if (key === 'n') return { type: 'new' };
  if (key === '/') return { type: 'search' };
  if (key === 't') return { type: 'today' };
  if (TAB_KEYS[key]) return { type: 'tab', value: TAB_KEYS[key] };
  if (view === 'calendar') {
    if (key === 'm') return { type: 'calview', value: 'month' };
    if (key === 'w') return { type: 'calview', value: 'week' };
    if (key === 'PageUp') return { type: 'period', value: -1 };
    if (key === 'PageDown') return { type: 'period', value: 1 };
    if (idle) {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[key];
      if (step) return { type: 'day', value: step };
    }
  }
  return null;
}
