// Estados vacíos con acción directa (AG-035) y estado de carga (AG-019).
//
// Cada `.empty` lleva `[data-slot="illustration"]`, un texto corto y un botón `[data-role="action"]`:
//   data-target="id"            → pulsa el botón con ese id (el «Añadir» de su lista)
//   data-action="create"        → nuevo evento (con la fecha del calendario o sin fecha en la bandeja, según el contexto)
//   data-action="clear-filters" → quita los filtros de Próximos
// Carga: los paneles Hoy, Calendario y Próximos empiezan con data-state="loading" (esqueleto sin texto) y pasan a
// `ready` en el primer pintado.

import * as store from '../state/store.js';
import { byId, role, setData, setText } from './dom.js';
import { currentView } from './tabs.js';
import { openers } from '../views/openers.js';

const PANELS = ['panel-today', 'panel-calendar', 'panel-radar'];

function createFromContext(trigger) {
  const view = currentView();
  if (view === 'calendar') openers.quickAdd(trigger, { date: store.state.ui.selectedDate });
  else if (view === 'radar' && store.state.ui.radarScope === 'inbox') openers.quickAdd(trigger, { undated: true });
  else openers.quickAdd(trigger);
}

export function initEmptyActions() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('.empty [data-role="action"]');
    if (!button) return;
    const { target, action } = button.dataset;
    if (target) byId(target).click();
    else if (action === 'create') createFromContext(button);
    else if (action === 'clear-filters') store.setUi({ filterCategories: new Set(), filterSubjects: new Set() });
  });
}

/** Cambia la acción de un estado vacío (p. ej. «Quitar filtros» cuando no hay resultados por los filtros). */
export function setEmptyAction(empty, action, label) {
  const button = role(empty, 'action');
  delete button.dataset.target;
  button.dataset.action = action;
  setText(button, 'action-label', label);
}

/** Marca los paneles como cargados (esqueleto fuera). Idempotente. */
export function finishLoading() {
  for (const id of PANELS) {
    const panel = byId(id);
    if (panel.dataset.state === 'ready') continue;
    setData(panel, { state: 'ready' });
    panel.removeAttribute('aria-busy');
  }
}
