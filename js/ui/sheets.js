// Patrón único de sheets/modales:
//   <section role="dialog" aria-modal="true" hidden> + scrim compartido (#scrim).
//   Abrir:  quitar `hidden` → data-state="closed" → (reflow) → data-state="open".
//   Cerrar: data-state="closed" y, tras EXIT_MS, `hidden`.
//   Foco: entra al control [data-autofocus] o al primero; al cerrar vuelve al disparador.
//   Escape cierra el sheet superior; <body data-scroll-lock> mientras haya alguno abierto.
//   Teclado de iOS: con el teclado abierto el sheet abierto pasa a data-state="keyboard" (ver ui/viewport.js).
//   Estructura de cada sheet: grabber + [data-role="sheet-header"] + [data-role="sheet-body"] (único scroll)
//   + [data-role="sheet-footer"] (siempre visible).

import { byId, role } from './dom.js';

export const EXIT_MS = 250;

const stack = []; // [{ id, el, trigger, onClose, baseline }]
const timers = new Map();
let keyboardOpen = false;

const openState = () => (keyboardOpen ? 'keyboard' : 'open');

/** Marca (o desmarca) el teclado en los sheets abiertos. */
export function setKeyboard(open) {
  if (open === keyboardOpen) return;
  keyboardOpen = open;
  for (const { el } of stack) {
    if (el.dataset.state === 'open' || el.dataset.state === 'keyboard') el.dataset.state = openState();
  }
}

const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href]';

function visible(el) {
  return el.getClientRects().length > 0;
}

function focusables(sheet) {
  return [...sheet.querySelectorAll(FOCUSABLE)].filter(visible);
}

function setScrim(open) {
  const scrim = byId('scrim');
  clearTimeout(timers.get(scrim));
  if (open) {
    scrim.hidden = false;
    scrim.dataset.state = 'closed';
    void scrim.offsetWidth;
    scrim.dataset.state = 'open';
  } else {
    scrim.dataset.state = 'closed';
    timers.set(
      scrim,
      setTimeout(() => {
        scrim.hidden = true;
      }, EXIT_MS),
    );
  }
}

function syncLock() {
  document.body.toggleAttribute('data-scroll-lock', stack.length > 0);
}

/** Id del sheet que está encima (el último abierto), o null. */
export const topSheetId = () => stack.at(-1)?.id ?? null;

export function isOpen(id) {
  return stack.some((s) => s.id === id);
}

/**
 * Huella del contenido editable de un sheet: valores de los controles y estado de los chips/interruptores
 * (aria-checked/pressed/selected). Comparada con la de la apertura, dice si hay cambios sin guardar.
 */
function signature(el) {
  const parts = [];
  for (const c of el.querySelectorAll('input, textarea, select')) {
    parts.push(`${c.name || c.id}=${c.type === 'checkbox' || c.type === 'radio' ? c.checked : c.value}`);
  }
  for (const c of el.querySelectorAll('[aria-checked], [aria-pressed], [aria-selected]')) {
    parts.push(`${c.getAttribute('aria-checked')}${c.getAttribute('aria-pressed')}${c.getAttribute('aria-selected')}`);
  }
  return parts.join('|');
}

/** ¿El sheet abierto `id` tiene cambios sin guardar? (solo los sheets con formulario) */
export function isDirty(id) {
  const entry = stack.find((s) => s.id === id);
  return Boolean(entry && entry.baseline !== null && signature(entry.el) !== entry.baseline);
}

export function openSheet(id, { trigger = document.activeElement, onClose = null } = {}) {
  if (isOpen(id)) return;
  const el = byId(id);
  clearTimeout(timers.get(el));
  const wasEmpty = stack.length === 0;

  el.hidden = false;
  el.dataset.state = 'closed';
  void el.offsetWidth; // reflow: permite animar la entrada
  el.dataset.state = openState();
  stack.push({ id, el, trigger, onClose, baseline: el.querySelector('form') ? signature(el) : null });
  if (wasEmpty) setScrim(true);
  syncLock();

  const preferred = el.querySelector('[data-autofocus]');
  const target = preferred && visible(preferred) ? preferred : focusables(el)[0];
  target?.focus({ preventScroll: true });
}

export function closeSheet(id) {
  const index = stack.findIndex((s) => s.id === id);
  if (index === -1) return;
  const [{ el, trigger, onClose }] = stack.splice(index, 1);

  el.dataset.state = 'closed';
  timers.set(
    el,
    setTimeout(() => {
      el.hidden = true;
    }, EXIT_MS),
  );
  if (stack.length === 0) setScrim(false);
  syncLock();

  // Devolver el foco al disparador (o a un destino razonable si ya no existe).
  const top = stack.at(-1);
  const fallback = top ? top.el : document.querySelector('[role="tab"][aria-selected="true"]');
  const back = trigger && trigger.isConnected && visible(trigger) ? trigger : fallback;
  back?.focus({ preventScroll: true });

  onClose?.();
}

export function closeTopSheet() {
  const top = stack.at(-1);
  if (top) closeSheet(top.id);
}

/**
 * Cierre «accidental» (toque en el scrim o Escape): si el formulario tiene cambios sin guardar pide confirmación.
 * Los botones de cerrar/cancelar del propio sheet son deliberados y cierran siempre.
 */
export async function requestCloseTopSheet() {
  const top = stack.at(-1);
  if (!top) return;
  if (isDirty(top.id)) {
    const discard = await confirmDialog({
      title: 'Descartar cambios',
      message: '¿Cerrar sin guardar?',
      confirmLabel: 'Descartar',
      cancelLabel: 'Seguir editando',
      variant: 'danger',
    });
    if (!discard) return;
  }
  if (isOpen(top.id)) closeSheet(top.id);
}

export function initSheets() {
  document.addEventListener('keydown', (event) => {
    const top = stack.at(-1);
    if (!top) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      requestCloseTopSheet();
    } else if (event.key === 'Tab') {
      const items = focusables(top.el);
      if (!items.length) return;
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  byId('scrim').addEventListener('click', requestCloseTopSheet);

  // Botones data-role="close" dentro de cualquier sheet.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-role="close"]');
    if (!button) return;
    const sheet = button.closest('[role="dialog"]');
    if (sheet) closeSheet(sheet.id);
  });
}

/**
 * Sheet de confirmación (id="sheet-confirm"). Resuelve true si se confirma, false si se cancela o se cierra.
 * variant: 'default' | 'danger' | 'alert' (alert = solo botón de aceptar).
 */
export function confirmDialog({ title, message, details = [], confirmLabel = 'Aceptar', cancelLabel = 'Cancelar', variant = 'default', trigger } = {}) {
  const sheet = byId('sheet-confirm');
  // Un segundo diálogo con otro abierto cierra el primero (resuelve false) en vez de dejar su promesa colgada.
  if (isOpen('sheet-confirm')) closeSheet('sheet-confirm');
  sheet.dataset.variant = variant;
  role(sheet, 'title').textContent = title;
  role(sheet, 'message').textContent = message;
  const list = role(sheet, 'details');
  list.replaceChildren(
    ...details.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );
  list.hidden = details.length === 0;
  role(sheet, 'confirm').textContent = confirmLabel;
  role(sheet, 'cancel').textContent = cancelLabel;
  role(sheet, 'cancel').hidden = variant === 'alert';

  return new Promise((resolve) => {
    let result = false;
    const confirmButton = role(sheet, 'confirm');
    const onConfirm = () => {
      result = true;
      closeSheet('sheet-confirm');
    };
    const onCancel = () => closeSheet('sheet-confirm');
    confirmButton.addEventListener('click', onConfirm, { once: true });
    role(sheet, 'cancel').addEventListener('click', onCancel, { once: true });
    openSheet('sheet-confirm', {
      trigger,
      onClose: () => {
        confirmButton.removeEventListener('click', onConfirm);
        role(sheet, 'cancel').removeEventListener('click', onCancel);
        resolve(result);
      },
    });
  });
}
