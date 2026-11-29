// Aplica la apariencia guardada (tema —con «Auto»—, acento y densidad) antes del primer pintado. Script clásico (la CSP no
// permite scripts en línea). Repite la lógica de js/lib/appearance.js; tests/appearance.test.js comprueba que coinciden.
try {
  var get = function (key) {
    return localStorage.getItem('dashboard.' + key);
  };
  var pick = function (value, allowed, fallback) {
    return allowed.indexOf(value) >= 0 ? value : fallback;
  };
  var themes = ['obsidian', 'paper', 'slate-glass', 'sand', 'nordic-moss'];
  var theme = pick(get('theme'), ['auto'].concat(themes), 'obsidian');
  if (theme === 'auto') {
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    theme = dark ? pick(get('themeDark'), ['obsidian', 'slate-glass', 'nordic-moss'], 'obsidian') : pick(get('themeLight'), ['paper', 'sand'], 'paper');
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-accent', pick(get('accent'), ['theme', 'azure', 'teal', 'green', 'amber', 'coral', 'rose', 'violet'], 'theme'));
  root.setAttribute('data-density-mode', pick(get('density'), ['comfortable', 'compact'], 'comfortable'));
} catch (e) {
  /* sin almacenamiento: se queda la apariencia por defecto */
}
