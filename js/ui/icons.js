// Iconos: <svg class="icon" aria-hidden="true"><use href="./assets/icons.svg#icon-NOMBRE"/></svg>
// Ruta relativa (GitHub Pages en subruta). Los iconos se piden con data-icon="nombre" y se hidratan aquí.

const SVG_NS = 'http://www.w3.org/2000/svg';
export const SPRITE_URL = './assets/icons.svg';

export function iconElement(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${SPRITE_URL}#icon-${name}`);
  svg.append(use);
  return svg;
}

/** Pone (o cambia) el icono de un contenedor. Un nombre vacío lo deja sin icono. */
export function setIcon(el, name) {
  if (name) el.dataset.icon = name;
  else delete el.dataset.icon;
  el.replaceChildren(...(name ? [iconElement(name)] : []));
}

/** Ilustración de un estado vacío o del primer uso: <svg class="illustration"><use href="…#illu-NOMBRE"/></svg>. */
export function illustrationElement(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'illustration');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${SPRITE_URL}#illu-${name}`);
  svg.append(use);
  return svg;
}

/** Hidrata todos los [data-icon] y [data-illustration] bajo `root` (incluido el propio root). */
export function hydrateIcons(root = document) {
  const targets = [...root.querySelectorAll('[data-icon]')];
  if (root instanceof Element && root.hasAttribute('data-icon')) targets.push(root);
  for (const el of targets) {
    const name = el.dataset.icon;
    if (name) el.replaceChildren(iconElement(name));
  }
  const slots = [...root.querySelectorAll('[data-illustration]')];
  if (root instanceof Element && root.hasAttribute('data-illustration')) slots.push(root);
  for (const el of slots) {
    const name = el.dataset.illustration;
    if (name) el.replaceChildren(illustrationElement(name));
  }
}
