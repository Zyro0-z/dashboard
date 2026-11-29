// Teclado de iOS y visualViewport.
// Expone en <html> dos custom properties NUMÉRICAS (px, sin unidad):
//   --vv-height  alto del viewport visual (lo que queda visible con el teclado abierto)
//   --vv-offset  espacio ocupado por el teclado bajo el viewport visual (0 con el teclado cerrado)
// y marca data-state="keyboard" en los sheets abiertos mientras el teclado está presente.

import { setKeyboard } from './sheets.js';

const KEYBOARD_MIN_PX = 120; // diferencia mínima layout/visual para considerar que hay teclado

export function initViewport() {
  const vv = window.visualViewport;
  const root = document.documentElement;

  const update = () => {
    const height = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    const offset = Math.max(0, window.innerHeight - height - top);
    root.style.setProperty('--vv-height', String(Math.round(height)));
    root.style.setProperty('--vv-offset', String(Math.round(offset)));
    setKeyboard(window.innerHeight - height > KEYBOARD_MIN_PX);
  };

  update();
  if (vv) {
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
  }
  window.addEventListener('resize', update);

  // Al enfocar un campo con el teclado abierto, lo trae a la vista dentro del cuerpo del sheet.
  document.addEventListener('focusin', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLElement) || !field.closest('[data-role="sheet-body"]')) return;
    setTimeout(() => field.scrollIntoView({ block: 'nearest' }), 250);
  });
}
