// Utilidades de DOM. El JS solo localiza elementos por `id` y `data-role` (nunca por estructura).

import { hydrateIcons } from './icons.js';

/** Elemento por id; falla con un mensaje claro si el contrato del DOM se ha roto. */
export function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Contrato DOM: falta el elemento con id="${id}"`);
  return el;
}

/** Primer descendiente con data-role="name". */
export function role(root, name) {
  const el = root.querySelector(`[data-role="${name}"]`);
  if (!el) throw new Error(`Contrato DOM: falta data-role="${name}"`);
  return el;
}

export function roles(root, name) {
  return [...root.querySelectorAll(`[data-role="${name}"]`)];
}

/** Clona un <template> y devuelve su elemento raíz (data-role="root"), con iconos hidratados. */
export function clone(templateId, rootRole = 'root') {
  const fragment = byId(templateId).content.cloneNode(true);
  const root = role(fragment, rootRole);
  hydrateIcons(fragment);
  return root;
}

/** Fija o elimina atributos data-*: null/undefined/false los elimina. */
export function setData(el, attrs) {
  for (const [key, value] of Object.entries(attrs)) {
    const name = `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
    if (value === null || value === undefined || value === false) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? 'true' : String(value));
  }
}

export function setText(root, name, text) {
  const el = role(root, name);
  el.textContent = text ?? '';
  return el;
}

/** Muestra u oculta con el atributo `hidden`. */
export function setVisible(el, visible) {
  el.hidden = !visible;
}

/** Valor numérico dinámico para el CSS (única inyección permitida desde JS). */
export function setVar(el, name, value) {
  el.style.setProperty(name, String(value));
}

/** Quita una custom property dinámica (vuelve al valor del CSS). */
export function clearVar(el, name) {
  el.style.removeProperty(name);
}

/** Rellena un <select> con opciones [{value,label}] y selecciona `selected`. */
export function fillSelect(select, options, selected) {
  select.replaceChildren(
    ...options.map(({ value, label }) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }),
  );
  if (selected !== undefined && selected !== null) select.value = selected;
}

/** Captura el puntero en `el` si es posible (un puntero ya terminado o sintético lanza; el gesto sigue funcionando sin captura). */
export function capture(el, pointerId) {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    /* sin captura */
  }
}
