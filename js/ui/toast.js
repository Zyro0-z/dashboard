// Aviso breve (#toast, role="status"). data-state="open|closed", data-kind="info|error".

import { byId, role } from './dom.js';
import { EXIT_MS } from './sheets.js';

let hideTimer = null;
let removeTimer = null;

export function showToast(text, { kind = 'info', ms = 3500 } = {}) {
  const toast = byId('toast');
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  role(toast, 'text').textContent = text;
  toast.dataset.kind = kind;
  toast.hidden = false;
  toast.dataset.state = 'closed';
  void toast.offsetWidth;
  toast.dataset.state = 'open';
  hideTimer = setTimeout(() => {
    toast.dataset.state = 'closed';
    removeTimer = setTimeout(() => {
      toast.hidden = true;
    }, EXIT_MS);
  }, ms);
}
