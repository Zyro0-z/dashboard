// Arrastrar un sheet hacia abajo para cerrarlo (CC-049, AG-033). Solo desde el tirador y la cabecera (el cuerpo conserva su
// scroll). El desplazamiento va en `--drag-y` (px, numérico) del sheet y `data-dragging="true"` mientras dura el gesto.
// Al soltar: cierra (con la confirmación habitual si el formulario tiene cambios) o vuelve a su sitio.
// Equivalentes accesibles: el botón de cerrar de la cabecera, el scrim y Escape.

import { EXIT_MS, isOpen, requestCloseTopSheet, topSheetId } from './sheets.js';
import { sheetDragResult, sheetOffset } from '../lib/gestures.js';
import { capture, clearVar, setVar } from './dom.js';

const HANDLE = '[data-slot="grabber"], [data-role="sheet-header"]';
const INTERACTIVE = 'button, a, input, select, textarea';

export function initSheetDrag() {
  let drag = null;

  const reset = (sheet) => {
    delete sheet.dataset.dragging;
    clearVar(sheet, '--drag-y');
  };

  document.addEventListener('pointerdown', (event) => {
    if (drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const handle = event.target.closest?.(HANDLE);
    if (!handle) return;
    if (event.target.closest(INTERACTIVE) && !event.target.closest('[data-slot="grabber"]')) return;
    const sheet = handle.closest('.sheet');
    if (!sheet || topSheetId() !== sheet.id || sheet.dataset.state === 'closed') return;
    drag = { sheet, handle, id: event.pointerId, y: event.clientY, t: event.timeStamp, dy: 0, moved: false };
    capture(handle, event.pointerId);
  });

  document.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(drag.dy) < 4) return;
    drag.moved = true;
    drag.sheet.dataset.dragging = 'true';
    setVar(drag.sheet, '--drag-y', Math.round(sheetOffset(drag.dy)));
    event.preventDefault();
  });

  const finish = async (event, cancelled) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { sheet, dy, t, moved } = drag;
    drag = null;
    if (!moved) return;
    const result = cancelled ? 'snap' : sheetDragResult({ dy, dt: event.timeStamp - t, height: sheet.getBoundingClientRect().height });
    delete sheet.dataset.dragging;
    if (result === 'snap') {
      clearVar(sheet, '--drag-y');
      return;
    }
    await requestCloseTopSheet();
    if (isOpen(sheet.id)) clearVar(sheet, '--drag-y'); // siguió abierto (cambios sin guardar y «Seguir editando»)
    else setTimeout(() => reset(sheet), EXIT_MS + 50);
  };
  document.addEventListener('pointerup', (event) => finish(event, false));
  document.addEventListener('pointercancel', (event) => finish(event, true));
}
