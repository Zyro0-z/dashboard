// Tirar para sincronizar (CC-053): con el scroll arriba del todo, arrastrar hacia abajo muestra #pull-sync y, al soltar
// pasado el umbral, sincroniza. Solo táctil y solo con la sincronización conectada. `#pull-sync[data-state]` =
// `idle` | `pulling` | `ready` | `syncing`; el recorrido va en su custom property `--pull` (px, numérico).

import { PULL_THRESHOLD, pullOffset, pullState } from '../lib/gestures.js';
import { sync } from '../sync/service.js';
import { byId, clearVar, role, setData, setText, setVar } from './dom.js';
import { showToast } from './toast.js';

const LABELS = { pulling: 'Tirar para sincronizar', ready: 'Soltar para sincronizar', syncing: 'Sincronizando' };
const MIN_SYNCING_MS = 600;
const START_PX = 6;

export function initPullSync() {
  const scroll = byId('app-scroll');
  const el = byId('pull-sync');
  let drag = null;
  let busy = false;

  const show = (state, offset) => {
    el.hidden = false;
    setData(el, { state });
    setText(el, 'label', LABELS[state] ?? '');
    setVar(el, '--pull', Math.round(offset));
  };
  const hide = () => {
    setData(el, { state: 'idle' });
    clearVar(el, '--pull');
    el.hidden = true;
  };

  const run = async () => {
    busy = true;
    show('syncing', PULL_THRESHOLD);
    const started = performance.now();
    const result = await sync.syncNow('manual');
    const wait = MIN_SYNCING_MS - (performance.now() - started);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    hide();
    busy = false;
    if (sync.simulated) showToast('Simulación: sin peticiones.');
    else if (result.ok) showToast('Sincronizado.');
    else if (!result.skipped) showToast(sync.getState().message?.text || 'No se pudo sincronizar.');
  };

  scroll.addEventListener(
    'touchstart',
    (event) => {
      drag = null;
      if (busy || event.touches.length !== 1 || scroll.scrollTop > 0 || document.body.hasAttribute('data-scroll-lock') || !sync.isConnected()) return;
      const t = event.touches[0];
      drag = { x: t.clientX, y: t.clientY, active: false, state: 'idle' };
    },
    { passive: true },
  );

  scroll.addEventListener(
    'touchmove',
    (event) => {
      if (!drag) return;
      const t = event.touches[0];
      const dy = t.clientY - drag.y;
      if (!drag.active) {
        if (Math.abs(t.clientX - drag.x) > Math.abs(dy) || dy < 0 || scroll.scrollTop > 0) {
          drag = null;
          return;
        }
        if (dy < START_PX) return;
        drag.active = true;
      }
      const offset = pullOffset(dy);
      drag.state = pullState(offset);
      show(drag.state, offset);
      event.preventDefault();
    },
    { passive: false },
  );

  const end = (cancelled) => {
    const current = drag;
    drag = null;
    if (!current?.active) return;
    if (!cancelled && current.state === 'ready') run();
    else hide();
  };
  scroll.addEventListener('touchend', () => end(false));
  scroll.addEventListener('touchcancel', () => end(true));
}
