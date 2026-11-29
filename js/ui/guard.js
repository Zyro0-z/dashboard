// Ejecución protegida de acciones del usuario: un fallo técnico nunca puede ser silencioso (CC-002).
//   attempt(sheet, fn, mensaje)  → corre fn; si lanza, deja el sheet abierto con el mensaje en su [data-role="error"].
//   guarded(fn, mensaje)         → igual, pero el aviso es un toast (acciones sin sheet).
//   installGlobalErrorHandlers() → window.onerror / unhandledrejection al registro de errores.

import { now, nowMs } from '../lib/clock.js';
import { logError } from '../lib/errorlog.js';
import { fieldFor } from '../lib/fieldmap.js';
import { byId, role } from './dom.js';
import { showToast } from './toast.js';

const TEXT_SAVE = 'No se pudo guardar.';

export function reportError(source, error) {
  console.error(error);
  const n = now();
  logError(source, error, `${n.date} ${n.time}`);
}

/** @returns {Promise<{ok:true, value:any}|{ok:false}>} */
export async function attempt(sheet, fn, message = TEXT_SAVE) {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    reportError('formulario', error);
    const el = role(sheet, 'error');
    el.textContent = message;
    el.hidden = false;
    return { ok: false };
  }
}

export async function guarded(fn, message = TEXT_SAVE) {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    reportError('acción', error);
    showToast(message, { kind: 'error' });
    return { ok: false };
  }
}

// ---------- Errores de validación en el formulario (AG-010) ----------

const FIELD_SELECTOR = 'input, textarea, select';

function resolveTarget(form, key) {
  if (!key) return null;
  const [kind, value] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (kind === 'id') return byId(value);
  const el = form.elements.namedItem(value);
  return el instanceof Element ? el : null;
}

/** Quita aria-invalid de todo el formulario. */
export function clearInvalid(form) {
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
}

/** Al editar un campo (o tocar un chip del grupo) deja de marcarse como inválido. */
export function watchInvalid(form) {
  const clear = (event) => event.target.closest?.('[aria-invalid]')?.removeAttribute('aria-invalid');
  form.addEventListener('input', clear);
  form.addEventListener('change', clear);
  form.addEventListener('click', clear);
}

/**
 * Muestra los errores en el pie del sheet, marca con aria-invalid el campo de cada uno y enfoca el primero.
 * Con una lista vacía limpia todo.
 */
export function showFormErrors(sheet, form, entity, messages) {
  const el = role(sheet, 'error');
  el.textContent = [...new Set(messages)].join(' ');
  el.hidden = messages.length === 0;
  clearInvalid(form);
  const targets = [...new Set(messages.map((m) => resolveTarget(form, fieldFor(entity, m))).filter(Boolean))];
  for (const target of targets) target.setAttribute('aria-invalid', 'true');
  const first = targets[0];
  if (first) (first.matches(FIELD_SELECTOR) ? first : first.querySelector(`${FIELD_SELECTOR}, button`))?.focus({ preventScroll: true });
}

let lastToastAt = 0;

export function installGlobalErrorHandlers(target = window) {
  const onFailure = (source) => (event) => {
    reportError(source, event.reason ?? event.error ?? event.message);
    const t = nowMs();
    if (t - lastToastAt > 4000) {
      lastToastAt = t;
      showToast('Algo ha fallado.', { kind: 'error' });
    }
  };
  target.addEventListener('error', onFailure('error'));
  target.addEventListener('unhandledrejection', onFailure('promesa'));
}
