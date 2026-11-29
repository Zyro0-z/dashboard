// Aviso breve (#toast, role="status"). data-state="open|closed", data-kind="info|error".
// Con `action: { label, onClick }` muestra un botón ([data-role="action"], p. ej. «Deshacer») y dura más.
// `ms: 0` lo deja fijo hasta que se pulse la acción o llegue otro aviso.

import { byId, role } from './dom.js';
import { EXIT_MS } from './sheets.js';

export const ACTION_MS = 6000;

let hideTimer = null;
let removeTimer = null;
let actionHandler = null;

function hide(toast) {
  toast.dataset.state = 'closed';
  removeTimer = setTimeout(() => {
    toast.hidden = true;
  }, EXIT_MS);
}

export function hideToast() {
  const toast = byId('toast');
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  hide(toast);
}

export function showToast(text, { kind = 'info', ms, action = null } = {}) {
  const toast = byId('toast');
  const duration = ms ?? (action ? ACTION_MS : 3500);
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  role(toast, 'text').textContent = text;
  const button = role(toast, 'action');
  if (actionHandler) button.removeEventListener('click', actionHandler);
  actionHandler = null;
  button.hidden = !action;
  if (action) {
    button.textContent = action.label;
    actionHandler = async () => {
      hideToast();
      try {
        await action.onClick();
      } catch (error) {
        console.error(error);
        showToast('No se pudo completar.', { kind: 'error' });
      }
    };
    button.addEventListener('click', actionHandler);
  }
  toast.dataset.kind = kind;
  toast.hidden = false;
  toast.dataset.state = 'closed';
  void toast.offsetWidth;
  toast.dataset.state = 'open';
  if (duration > 0) hideTimer = setTimeout(() => hide(toast), duration);
}
