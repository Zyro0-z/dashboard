// Deslizar una fila (CC-049, AG-033): derecha = completar, izquierda = borrar. Solo táctil/lápiz (con ratón están los botones).
// El desplazamiento va en `--swipe-x` (px, numérico); `data-swipe` = `none` | `complete` | `delete` y `data-swiping="true"` mientras dura.
// El scroll vertical manda: si el gesto es más vertical que horizontal se abandona. Tras un deslizamiento el clic se descarta.

import { swipeIntent, swipeOffset, swipeResult } from '../lib/gestures.js';
import { capture, clearVar, setVar } from './dom.js';

const SKIP = '[data-role="swipe-actions"], [data-role="status-btn"], [data-role="attend"], [data-role="toggle"], input, select, textarea';

/**
 * @param {HTMLElement} row
 * @param {{onComplete?:Function, onDelete?:Function}} handlers (si falta uno, ese sentido no se ofrece)
 */
export function bindSwipe(row, { onComplete, onDelete }) {
  const can = { canComplete: Boolean(onComplete), canDelete: Boolean(onDelete) };
  let drag = null;
  let swallowClick = false;

  const rest = () => {
    row.dataset.swipe = 'none';
    delete row.dataset.swiping;
    clearVar(row, '--swipe-x');
  };

  row.addEventListener('pointerdown', (event) => {
    if (drag || event.pointerType === 'mouse' || !event.isPrimary) return;
    if (event.target.closest?.(SKIP)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, locked: false };
  });

  row.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.locked) {
      const intent = swipeIntent(dx, dy);
      if (intent === null) return;
      if (intent === 'vertical') {
        drag = null;
        return;
      }
      drag.locked = true;
      capture(row, event.pointerId);
      row.dataset.swiping = 'true';
    }
    const offset = swipeOffset(dx, can);
    setVar(row, '--swipe-x', Math.round(offset));
    row.dataset.swipe = offset > 0 ? 'complete' : offset < 0 ? 'delete' : 'none';
    event.preventDefault();
  });

  const finish = async (event, cancelled) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { locked, x, t } = drag;
    drag = null;
    if (!locked) return;
    swallowClick = true;
    setTimeout(() => {
      swallowClick = false;
    }, 0);
    const result = cancelled ? null : swipeResult(event.clientX - x, event.timeStamp - t, can);
    rest();
    if (result === 'complete') await onComplete();
    else if (result === 'delete') await onDelete();
  };
  row.addEventListener('pointerup', (event) => finish(event, false));
  row.addEventListener('pointercancel', (event) => finish(event, true));

  row.addEventListener(
    'click',
    (event) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  row.dataset.swipe = 'none';
}
