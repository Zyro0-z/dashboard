// Controles de selección. Todos usan atributos semánticos:
//   - chips:      <button data-role="chip" data-group data-value aria-pressed="true|false">
//   - segmentado: <button role="radio" data-role="chip" ... aria-checked="true|false"> dentro de role="radiogroup"
//   - interruptor: <button role="switch" aria-checked="true|false">
// Los chips dinámicos se crean clonando #tpl-chip.

import { clone, role, roles, setData } from './dom.js';
import { setIcon } from './icons.js';
import { shapeOf } from '../lib/shapes.js';

const stateAttr = (el) => (el.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed');
const isOn = (el) => el.getAttribute(stateAttr(el)) === 'true';
const mark = (el, on) => el.setAttribute(stateAttr(el), String(on));

/**
 * Grupo de selección única de chips/segmentos estáticos dentro de `root`.
 * @returns {{ get(): string|null, set(value: string|null): void }}
 */
export function bindChoice(root, group, { onChange } = {}) {
  const chips = roles(root, 'chip').filter((c) => c.dataset.group === group);
  const api = {
    get: () => chips.find(isOn)?.dataset.value ?? null,
    set(value) {
      for (const chip of chips) mark(chip, chip.dataset.value === value);
    },
  };
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      api.set(chip.dataset.value);
      onChange?.(chip.dataset.value);
    });
  }
  return api;
}

/** Grupo de selección múltiple estático (p. ej. días de la semana). */
export function bindMulti(root, group, { onChange } = {}) {
  const chips = roles(root, 'chip').filter((c) => c.dataset.group === group);
  const api = {
    get: () => chips.filter(isOn).map((c) => c.dataset.value),
    set(values) {
      const wanted = new Set(values.map(String));
      for (const chip of chips) mark(chip, wanted.has(chip.dataset.value));
    },
  };
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      mark(chip, !isOn(chip));
      onChange?.(api.get());
    });
  }
  return api;
}

/**
 * Lista de chips dinámica dentro de `container`. Cada ítem: { value, label?, icon?, cat?, subject?, swatch? }.
 * `allowEmpty` permite deseleccionar tocando el chip activo (selección única).
 */
export function chipList(container, { onChange, allowEmpty = false } = {}) {
  let value = null;
  const api = {
    get: () => value,
    set(next) {
      value = next;
      for (const chip of roles(container, 'root')) chip.setAttribute('aria-pressed', String(chip.dataset.value === String(next)));
    },
    render(items, selected = null) {
      value = selected;
      container.replaceChildren(
        ...items.map((item) => {
          const chip = clone('tpl-chip');
          chip.dataset.value = String(item.value);
          setData(chip, { cat: item.cat, subject: item.subject, shape: shapeOf(item.cat) });
          chip.setAttribute('aria-pressed', String(String(item.value) === String(selected)));
          if (item.ariaLabel || (!item.label && item.icon)) chip.setAttribute('aria-label', item.ariaLabel ?? item.value);
          const icon = role(chip, 'icon');
          if (item.icon) setIcon(icon, item.icon);
          else icon.hidden = true;
          const shape = role(chip, 'shape');
          shape.hidden = !item.cat || Boolean(item.swatch);
          const swatch = role(chip, 'swatch');
          swatch.hidden = !item.swatch;
          const label = role(chip, 'label');
          label.textContent = item.label ?? '';
          label.hidden = !item.label;
          chip.addEventListener('click', () => {
            const next = allowEmpty && value === chip.dataset.value ? null : chip.dataset.value;
            api.set(next);
            onChange?.(next);
          });
          return chip;
        }),
      );
    },
    /** Lleva el chip activo a la vista dentro de una fila con scroll horizontal. */
    reveal() {
      roles(container, 'root').find((c) => c.getAttribute('aria-pressed') === 'true')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    },
  };
  return api;
}

/** Interruptor <button role="switch">. */
export function bindSwitch(button, { onChange } = {}) {
  const api = {
    get: () => button.getAttribute('aria-checked') === 'true',
    set(on) {
      button.setAttribute('aria-checked', String(Boolean(on)));
    },
  };
  button.addEventListener('click', () => {
    api.set(!api.get());
    onChange?.(api.get());
  });
  return api;
}

/** Botón «Más» (aria-expanded) que muestra/oculta el panel [data-role="more-panel"] de su formulario. */
export function bindMore(root) {
  const toggle = role(root, 'more');
  const panel = role(root, 'more-panel');
  const api = {
    set(open) {
      toggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    },
    get: () => toggle.getAttribute('aria-expanded') === 'true',
  };
  toggle.addEventListener('click', () => api.set(!api.get()));
  return api;
}

/**
 * Hora opcional: interruptor + <input type="time" name="…">. Apagado = sin hora (input deshabilitado y vacío).
 */
export function bindTimeSwitch(root, inputName = 'time', { fallback = '09:00', onChange } = {}) {
  const toggle = role(root, 'time-switch');
  const input = root.elements ? root.elements.namedItem(inputName) : root.querySelector(`[name="${inputName}"]`);
  const sw = bindSwitch(toggle, {
    onChange: (on) => {
      input.disabled = !on;
      if (on && !input.value) input.value = fallback;
      if (!on) input.value = '';
      onChange?.(on);
    },
  });
  return {
    get: () => (sw.get() ? input.value : ''),
    set(value) {
      sw.set(Boolean(value));
      input.disabled = !value;
      input.value = value || '';
    },
    isOn: sw.get,
  };
}
