// Gráficas de Notas como SVG generado por JS (AG-030). Sin colores ni estilos en línea: cada pieza lleva `data-part`
// (y `data-state`/`data-level`) y el aspecto es de CSS (currentColor y custom properties). Los valores dinámicos van en
// custom properties del <svg> (`--pct`), con `pathLength="100"` para que CSS pueda dibujarlos sin conocer la geometría.
// Todos llevan role="img" y un aria-label con el dato.

import { sparkline, weightSegments, SPARK_H, SPARK_W } from '../lib/charts.js';
import { setVar } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';

function svg(kind, viewBox, label) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  el.setAttribute('focusable', 'false');
  el.dataset.chart = kind;
  return el;
}

function part(parent, tag, name, attrs = {}) {
  const el = document.createElementNS(NS, tag);
  el.dataset.part = name;
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'data') {
      for (const [k, v] of Object.entries(value)) if (v !== null && v !== undefined) el.dataset[k] = v;
    } else el.setAttribute(key, String(value));
  }
  parent.append(el);
  return el;
}

/** Anillo de progreso: `pct` 0–100 en `--pct`. `label` es el texto accesible (y lo que se lee en el centro si lo hay). */
export function renderRing(container, { pct, label, state = null }) {
  const chart = svg('ring', '0 0 40 40', label);
  if (state) chart.dataset.state = state;
  setVar(chart, '--pct', pct);
  part(chart, 'circle', 'track', { cx: 20, cy: 20, r: 16, pathLength: 100 });
  part(chart, 'circle', 'value', { cx: 20, cy: 20, r: 16, pathLength: 100 });
  container.replaceChildren(chart);
}

/** Barra de pesos por evento (ver lib/charts.weightSegments). */
export function renderWeightBar(container, events, label) {
  const chart = svg('weights', '0 0 100 6', label);
  chart.setAttribute('preserveAspectRatio', 'none');
  for (const s of weightSegments(events)) {
    part(chart, 'rect', 'segment', { x: s.x, y: 0, width: s.width, height: 6, data: { state: s.state, level: s.level } });
  }
  container.replaceChildren(chart);
}

/** Evolución de las notas: línea con un punto por nota y la referencia del aprobado. */
export function renderSparkline(container, evolution, label) {
  const { points, path, line } = sparkline(evolution);
  const chart = svg('spark', `0 0 ${SPARK_W} ${SPARK_H}`, label);
  chart.setAttribute('preserveAspectRatio', 'none');
  part(chart, 'line', 'pass', { x1: 0, x2: SPARK_W, y1: line, y2: line });
  if (points.length > 1) part(chart, 'path', 'line', { d: path });
  for (const p of points) part(chart, 'circle', 'dot', { cx: p.x, cy: p.y, r: 1.6, data: { level: p.level } });
  container.replaceChildren(chart);
}
