// Diseño adaptable: fija `#shell[data-layout="compact|regular"]` y `<html data-pointer="fine|coarse">` con matchMedia.
// En escritorio la barra de pestañas pasa a ser la navegación lateral (la misma, con `aria-orientation="vertical"`)
// y aparece `#detail-pane`; en compacto el panel de detalle queda oculto.

import { DESKTOP_MIN_WIDTH, layoutForWidth, pointerKind } from '../lib/layout.js';
import { byId } from './dom.js';

let layout = 'compact';
const listeners = new Set();

export const currentLayout = () => layout;
export const isRegular = () => layout === 'regular';

/** Avisa cuando cambia el diseño (compacto a escritorio). */
export function onLayoutChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function apply(next) {
  const changed = next !== layout;
  layout = next;
  byId('shell').dataset.layout = next;
  byId('tabbar').setAttribute('aria-orientation', next === 'regular' ? 'vertical' : 'horizontal');
  byId('detail-pane').hidden = next !== 'regular';
  if (changed) for (const fn of listeners) fn(next);
}

export function initLayout() {
  const width = window.matchMedia(`(min-width: ${DESKTOP_MIN_WIDTH}px)`);
  const fine = window.matchMedia('(pointer: fine)');
  const hover = window.matchMedia('(hover: hover)');
  const update = () => {
    apply(layoutForWidth(width.matches ? DESKTOP_MIN_WIDTH : 0));
    const pointer = pointerKind({ fine: fine.matches, hover: hover.matches });
    document.documentElement.dataset.pointer = pointer;
    byId('btn-shortcuts').hidden = pointer !== 'fine'; // la ayuda de atajos solo tiene sentido con teclado y ratón
  };
  for (const query of [width, fine, hover]) query.addEventListener('change', update);
  update();
}
