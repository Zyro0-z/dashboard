// Grupos de chips de selección única: botones [data-role="chip"][data-group="grupo"][data-value="valor"]
// con aria-pressed="true|false".

import { roles } from './dom.js';

/**
 * Enlaza un grupo de chips estáticos dentro de `root`.
 * @returns {{ get(): string|null, set(value: string|null): void }}
 */
export function bindChoice(root, group, { onChange } = {}) {
  const chips = roles(root, 'chip').filter((c) => c.dataset.group === group);
  const api = {
    get() {
      return chips.find((c) => c.getAttribute('aria-pressed') === 'true')?.dataset.value ?? null;
    },
    set(value) {
      for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.value === value));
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
