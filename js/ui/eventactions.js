// Acciones rápidas sobre un evento en una lista (filas de «Próximos» y eventos del timeline): completar y borrar,
// por botones (accesibles) y por deslizamiento táctil. Todas ofrecen «Deshacer». Las ocurrencias de un evento recurrente
// solo afectan a esa vez (hecha / saltada); el evento base no se toca.

import { STATUS_LABELS } from '../lib/constants.js';
import * as store from '../state/store.js';
import { role, setText } from './dom.js';
import { guarded } from './guard.js';
import { bindSwipe } from './swipe.js';
import { showToast } from './toast.js';

export async function completeEvent(event) {
  const next = event.status === 'done' ? 'pending' : 'done';
  const result = await guarded(() => store.setEventStatus(event.id, next, event.occurrence?.baseDate ?? null));
  if (result.ok) showToast(`${STATUS_LABELS[next]}.`, { action: { label: 'Deshacer', onClick: result.value } });
}

export async function removeEvent(event) {
  const recurring = Boolean(event.occurrence?.recurring);
  const result = await guarded(() => (recurring ? store.skipOccurrence(event.id, event.occurrence.baseDate) : store.deleteEvent(event.id)));
  if (result.ok) showToast(recurring ? 'Saltada.' : 'Evento eliminado.', { action: { label: 'Deshacer', onClick: result.value } });
}

/** Activa en una fila `[data-swipe]` sus botones `swipe-done`/`swipe-delete` y el deslizamiento táctil. */
export function bindEventActions(row, event) {
  const recurring = Boolean(event.occurrence?.recurring);
  const container = role(row, 'swipe-actions');
  container.hidden = false;
  setText(row, 'swipe-done-label', event.status === 'done' ? STATUS_LABELS.pending : STATUS_LABELS.done);
  setText(row, 'swipe-delete-label', recurring ? 'Saltar' : 'Eliminar');
  role(row, 'swipe-done').addEventListener('click', () => completeEvent(event));
  role(row, 'swipe-delete').addEventListener('click', () => removeEvent(event));
  bindSwipe(row, { onComplete: () => completeEvent(event), onDelete: () => removeEvent(event) });
}
