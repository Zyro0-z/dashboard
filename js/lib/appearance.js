// Apariencia por dispositivo (CC-051): tema Auto, acento y densidad (lógica pura; sin DOM ni almacenamiento).
// Todo vive en localStorage (`dashboard.<clave>`) y NO se sincroniza. js/boot-theme.js repite esta lógica (script clásico
// sin imports) para aplicar la apariencia antes del primer pintado; un test comprueba que ambos coinciden.

import { THEMES, THEME_MODES } from './constants.js';

export { THEME_MODES };
/** `color-scheme` de cada tema (coincide con styles/tokens.css; lo verifica un test). */
export const THEME_SCHEME = { obsidian: 'dark', paper: 'light', 'slate-glass': 'dark', sand: 'light', 'nordic-moss': 'dark' };
export const DARK_THEMES = THEMES.filter((t) => THEME_SCHEME[t] === 'dark');
export const LIGHT_THEMES = THEMES.filter((t) => THEME_SCHEME[t] === 'light');
export const AUTO_DEFAULTS = { dark: 'obsidian', light: 'paper' };

/** `theme` = acento propio del tema; el resto, 7 acentos con variante clara y oscura en CSS. */
export const ACCENTS = ['theme', 'azure', 'teal', 'green', 'amber', 'coral', 'rose', 'violet'];
export const ACCENT_LABELS = { theme: 'Tema', azure: 'Azul', teal: 'Turquesa', green: 'Verde', amber: 'Ámbar', coral: 'Coral', rose: 'Rosa', violet: 'Violeta' };
export const DENSITIES = ['comfortable', 'compact'];
export const DENSITY_LABELS = { comfortable: 'Cómoda', compact: 'Compacta' };

/** Claves de localStorage (sin el prefijo `dashboard.`). `theme` es la preferencia de siempre. */
export const APPEARANCE_KEYS = { theme: 'theme', autoDark: 'themeDark', autoLight: 'themeLight', accent: 'accent', density: 'density' };

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/** Valores seguros a partir de lo guardado (cualquier cosa inválida cae al valor por defecto). */
export function sanitizeAppearance(raw = {}) {
  return {
    theme: pick(raw.theme, THEME_MODES, 'obsidian'),
    autoDark: pick(raw.autoDark, DARK_THEMES, AUTO_DEFAULTS.dark),
    autoLight: pick(raw.autoLight, LIGHT_THEMES, AUTO_DEFAULTS.light),
    accent: pick(raw.accent, ACCENTS, 'theme'),
    density: pick(raw.density, DENSITIES, 'comfortable'),
  };
}

/** Tema efectivo (uno de THEMES) dado el modo guardado y la preferencia del sistema. */
export function resolveTheme(settings, prefersDark) {
  const s = sanitizeAppearance(settings);
  if (s.theme !== 'auto') return s.theme;
  return prefersDark ? s.autoDark : s.autoLight;
}
