// Gestos táctiles (lógica pura): arrastrar un sheet hacia abajo para cerrarlo y deslizar filas para completar o borrar.
// Las unidades son píxeles y milisegundos (`event.timeStamp`).

/** Sheet: se cierra al soltar si bajó esta distancia (o el 30 % de su alto, lo que sea menor) o con un empujón rápido. */
export const SHEET_CLOSE_DISTANCE = 120;
export const SHEET_CLOSE_FRACTION = 0.3;
export const SHEET_FLICK_VELOCITY = 0.6; // px/ms
export const SHEET_FLICK_MIN = 40;

/** Desplazamiento mostrado al arrastrar un sheet: solo hacia abajo (hacia arriba no se mueve). */
export const sheetOffset = (dy) => Math.max(0, dy);

/** @returns {'close'|'snap'} */
export function sheetDragResult({ dy, dt, height }) {
  if (!(dy > 0)) return 'snap';
  const limit = Math.min(SHEET_CLOSE_DISTANCE, height > 0 ? height * SHEET_CLOSE_FRACTION : SHEET_CLOSE_DISTANCE);
  if (dy >= limit) return 'close';
  if (dt > 0 && dy >= SHEET_FLICK_MIN && dy / dt >= SHEET_FLICK_VELOCITY) return 'close';
  return 'snap';
}

/** Fila: distancia mínima al soltar para ejecutar la acción, recorrido máximo y umbral de intención. */
export const SWIPE_ACTION_DISTANCE = 72;
export const SWIPE_MAX = 120;
export const SWIPE_INTENT_PX = 8;
export const SWIPE_FLICK_VELOCITY = 0.5;
export const SWIPE_FLICK_MIN = 32;

/**
 * Intención del gesto tras moverse: horizontal si domina claramente el eje X; vertical si domina el Y (es scroll y se
 * abandona); null mientras no se haya movido lo bastante.
 * @returns {'horizontal'|'vertical'|null}
 */
export function swipeIntent(dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < SWIPE_INTENT_PX) return null;
  return ax > ay * 1.5 ? 'horizontal' : 'vertical';
}

/**
 * Desplazamiento mostrado: positivo = hacia la derecha (completar), negativo = hacia la izquierda (borrar). Solo en las
 * direcciones permitidas; pasado el recorrido máximo ofrece resistencia.
 */
export function swipeOffset(dx, { canComplete = true, canDelete = true } = {}) {
  if (dx > 0 && !canComplete) return 0;
  if (dx < 0 && !canDelete) return 0;
  const abs = Math.abs(dx);
  const eased = abs <= SWIPE_MAX ? abs : SWIPE_MAX + (abs - SWIPE_MAX) * 0.2;
  return Math.sign(dx) * eased;
}

/** @returns {'complete'|'delete'|null} */
export function swipeResult(dx, dt, { canComplete = true, canDelete = true } = {}) {
  const abs = Math.abs(dx);
  const fast = dt > 0 && abs >= SWIPE_FLICK_MIN && abs / dt >= SWIPE_FLICK_VELOCITY;
  if (abs < SWIPE_ACTION_DISTANCE && !fast) return null;
  if (dx > 0) return canComplete ? 'complete' : null;
  if (dx < 0) return canDelete ? 'delete' : null;
  return null;
}

/** Tirar para sincronizar: umbral al soltar, recorrido máximo mostrado y resistencia (el dedo recorre más que el contenido). */
export const PULL_THRESHOLD = 64;
export const PULL_MAX = 110;
export const PULL_RESISTANCE = 0.6;

/** Desplazamiento mostrado para un arrastre `dy` hacia abajo (0 si no es hacia abajo). */
export const pullOffset = (dy) => (dy > 0 ? Math.min(PULL_MAX, dy * PULL_RESISTANCE) : 0);

/** @returns {'idle'|'pulling'|'ready'} */
export function pullState(offset) {
  if (!(offset > 0)) return 'idle';
  return offset >= PULL_THRESHOLD ? 'ready' : 'pulling';
}
