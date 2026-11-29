// Apariencia por dispositivo (CC-051): tema (incl. Auto), acento y densidad. Se guarda en localStorage (`dashboard.*`),
// no se sincroniza y se aplica en <html> como `data-theme`, `data-accent` y `data-density-mode`.
// js/boot-theme.js hace lo mismo antes del primer pintado; aquí se mantiene al día (cambios y preferencia del sistema).

import { APPEARANCE_KEYS, resolveTheme, sanitizeAppearance } from '../lib/appearance.js';
import { byId, setData } from './dom.js';
import { bindChoice } from './chips.js';

const PREFIX = 'dashboard.';
const read = (key) => {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    /* almacenamiento no disponible: vale hasta cerrar la app */
  }
};

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let settings = sanitizeAppearance();
let controls = null;

function load(theme) {
  settings = sanitizeAppearance({
    theme,
    autoDark: read(APPEARANCE_KEYS.autoDark),
    autoLight: read(APPEARANCE_KEYS.autoLight),
    accent: read(APPEARANCE_KEYS.accent),
    density: read(APPEARANCE_KEYS.density),
  });
}

/** Aplica la apariencia. `theme` es el modo guardado en las preferencias (`auto` o un tema). */
export function applyAppearance(theme = settings.theme) {
  load(theme);
  const root = document.documentElement;
  const resolved = resolveTheme(settings, Boolean(media?.matches));
  if (root.dataset.theme !== resolved) root.dataset.theme = resolved;
  if (root.dataset.accent !== settings.accent) root.dataset.accent = settings.accent;
  if (root.dataset.densityMode !== settings.density) root.dataset.densityMode = settings.density;
  const meta = document.getElementById('meta-theme-color');
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (meta && /^#[0-9a-f]{6}$/i.test(bg) && meta.getAttribute('content') !== bg) meta.setAttribute('content', bg);
  if (controls) {
    controls.autoDark.set(settings.autoDark);
    controls.autoLight.set(settings.autoLight);
    controls.accent.set(settings.accent);
    controls.density.set(settings.density);
    const auto = byId('theme-auto');
    setData(auto, { state: settings.theme === 'auto' ? 'on' : 'off' });
    auto.hidden = settings.theme !== 'auto';
  }
}

/** Enlaza los controles de Ajustes → Apariencia (el selector de tema lo enlaza views/settings.js: lo guarda como preferencia). */
export function initAppearance(getTheme) {
  const save = (key, value) => {
    write(APPEARANCE_KEYS[key], value);
    applyAppearance(getTheme());
  };
  controls = {
    autoDark: bindChoice(byId('theme-auto-dark'), 'theme-dark', { onChange: (v) => save('autoDark', v) }),
    autoLight: bindChoice(byId('theme-auto-light'), 'theme-light', { onChange: (v) => save('autoLight', v) }),
    accent: bindChoice(byId('accent-options'), 'accent', { onChange: (v) => save('accent', v) }),
    density: bindChoice(byId('density-options'), 'density', { onChange: (v) => save('density', v) }),
  };
  media?.addEventListener?.('change', () => applyAppearance(getTheme()));
}
