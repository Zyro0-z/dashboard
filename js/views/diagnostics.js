// Diagnóstico del viewport (Ajustes > Diagnóstico): mide lo que el dispositivo declara y lo que se pinta,
// para localizar huecos bajo la barra de pestañas en iOS. Las sondas (100vh/svh/lvh/dvh, zonas seguras)
// están en el HTML y su CSS en styles/debug.css (no editable por el diseñador).

import { byId, clone, role, roles, setText } from '../ui/dom.js';

const probe = (name) => document.querySelector(`[data-probe="${name}"]`)?.getBoundingClientRect().height ?? 0;
const round = (n) => String(Math.round(n * 10) / 10);
const pair = (a, b) => `${round(a)} × ${round(b)}`;
const bottom = (id) => round(byId(id).getBoundingClientRect().bottom);

/** Lista [clave, valor] con las medidas actuales. */
export function measure() {
  const vv = window.visualViewport;
  const standalone = window.navigator.standalone === true;
  const displayMode = window.matchMedia('(display-mode: standalone)').matches;
  const innerH = window.innerHeight;
  const tabbarBottom = byId('tabbar').getBoundingClientRect().bottom;
  return [
    ['innerWidth × innerHeight', pair(window.innerWidth, innerH)],
    ['visualViewport', vv ? `${pair(vv.width, vv.height)} · top ${round(vv.offsetTop)}` : 'no disponible'],
    ['screen', pair(window.screen.width, window.screen.height)],
    ['100vh', round(probe('vh'))],
    ['100svh', round(probe('svh'))],
    ['100lvh', round(probe('lvh'))],
    ['100dvh', round(probe('dvh'))],
    ['safe-area top', round(probe('safe-top'))],
    ['safe-area bottom', round(probe('safe-bottom'))],
    ['navigator.standalone', String(standalone)],
    ['display-mode: standalone', String(displayMode)],
    ['bottom #shell', bottom('shell')],
    ['bottom #app-scroll', bottom('app-scroll')],
    ['bottom #tabbar', bottom('tabbar')],
    ['hueco bajo #tabbar', round(innerH - tabbarBottom)],
  ];
}

export function renderDiagnostics() {
  const panel = roles(document, 'debug')[0];
  if (!panel) return;
  const rows = measure().map(([key, value]) => {
    const row = clone('tpl-debug-row');
    setText(row, 'key', key);
    setText(row, 'val', value);
    return row;
  });
  role(panel, 'debug-list').replaceChildren(...rows);
}

export function initDiagnostics() {
  byId('btn-debug').addEventListener('click', renderDiagnostics);
  window.addEventListener('resize', () => {
    if (!byId('panel-settings').hidden && byId('settings').dataset.subview === 'diagnostics') renderDiagnostics();
  });
}
