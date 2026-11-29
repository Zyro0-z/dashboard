import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { ACCENTS, DARK_THEMES, DENSITIES, LIGHT_THEMES, THEME_MODES, THEME_SCHEME, resolveTheme, sanitizeAppearance } from '../js/lib/appearance.js';
import { THEMES } from '../js/lib/constants.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = readFileSync(join(root, 'styles/tokens.css'), 'utf8');
const layout = readFileSync(join(root, 'styles/layout.css'), 'utf8');
const bootSource = readFileSync(join(root, 'js/boot-theme.js'), 'utf8');

test('THEME_SCHEME coincide con el color-scheme de cada tema en tokens.css', () => {
  for (const theme of THEMES) {
    const block = tokens.split(/\n(?=:root,|\[data-theme=)/).find((b) => b.includes(`[data-theme="${theme}"]`));
    assert.ok(block, theme);
    assert.match(block, new RegExp(`color-scheme: ${THEME_SCHEME[theme]};`), theme);
  }
  assert.ok(DARK_THEMES.length >= 2 && LIGHT_THEMES.length >= 2);
});

test('resolveTheme: Auto sigue al sistema y usa el tema oscuro/claro elegido; el resto no cambia', () => {
  assert.equal(resolveTheme({ theme: 'auto' }, true), 'obsidian');
  assert.equal(resolveTheme({ theme: 'auto' }, false), 'paper');
  assert.equal(resolveTheme({ theme: 'auto', autoDark: 'nordic-moss', autoLight: 'sand' }, true), 'nordic-moss');
  assert.equal(resolveTheme({ theme: 'auto', autoDark: 'nordic-moss', autoLight: 'sand' }, false), 'sand');
  assert.equal(resolveTheme({ theme: 'sand' }, true), 'sand');
  assert.equal(resolveTheme({ theme: 'neon' }, true), 'obsidian');
  assert.equal(resolveTheme({ theme: 'auto', autoDark: 'paper', autoLight: 'obsidian' }, true), 'obsidian', 'un tema claro no vale como oscuro');
});

test('sanitizeAppearance: valores inválidos caen al por defecto', () => {
  assert.deepEqual(sanitizeAppearance({ accent: 'x', density: 'x', autoDark: 'paper', autoLight: 'obsidian', theme: 'x' }), {
    theme: 'obsidian', autoDark: 'obsidian', autoLight: 'paper', accent: 'theme', density: 'comfortable',
  });
  assert.ok(THEME_MODES.includes('auto') && ACCENTS.length >= 6 && ACCENTS.length <= 8 && DENSITIES.length === 2);
});

test('cada acento tiene variante clara y oscura en CSS y muestra en el chip', () => {
  for (const accent of ACCENTS.filter((a) => a !== 'theme')) {
    assert.ok(layout.includes(`html[data-accent="${accent}"] {`), `acento ${accent}`);
    assert.ok(layout.includes(`html[data-accent="${accent}"]:is([data-theme="paper"], [data-theme="sand"])`), `claro ${accent}`);
    assert.ok(layout.includes(`[data-group="accent"][data-value="${accent}"]`), `muestra ${accent}`);
  }
});

/** Ejecuta js/boot-theme.js con un almacenamiento y una preferencia de sistema simulados. */
function boot(store, prefersDark, { throwing = false } = {}) {
  const attrs = {};
  const sandbox = {
    localStorage: throwing ? { getItem() { throw new Error('bloqueado'); } } : { getItem: (k) => store[k] ?? null },
    window: { matchMedia: (q) => ({ matches: q.includes('dark') ? prefersDark : false }) },
    document: { documentElement: { setAttribute: (k, v) => (attrs[k] = v) } },
  };
  vm.runInNewContext(bootSource, sandbox);
  return attrs;
}

test('boot-theme.js aplica lo mismo que lib/appearance.js (sin flash)', () => {
  const stored = [undefined, 'auto', 'sand', 'neon', 'paper'];
  for (const theme of stored) {
    for (const prefersDark of [true, false]) {
      for (const [dark, light] of [[undefined, undefined], ['slate-glass', 'sand'], ['paper', 'obsidian']]) {
        const store = {};
        if (theme) store['dashboard.theme'] = theme;
        if (dark) store['dashboard.themeDark'] = dark;
        if (light) store['dashboard.themeLight'] = light;
        store['dashboard.accent'] = 'coral';
        store['dashboard.density'] = 'compact';
        const attrs = boot(store, prefersDark);
        const expected = resolveTheme({ theme, autoDark: dark, autoLight: light }, prefersDark);
        assert.equal(attrs['data-theme'], expected, JSON.stringify({ theme, dark, light, prefersDark }));
        assert.equal(attrs['data-accent'], 'coral');
        assert.equal(attrs['data-density-mode'], 'compact');
      }
    }
  }
});

test('boot-theme.js: sin almacenamiento o con valores basura no rompe y no aplica nada', () => {
  assert.deepEqual(boot({}, true, { throwing: true }), {});
  const attrs = boot({ 'dashboard.accent': '"><x', 'dashboard.density': 'enorme' }, false);
  assert.equal(attrs['data-accent'], 'theme');
  assert.equal(attrs['data-density-mode'], 'comfortable');
});
