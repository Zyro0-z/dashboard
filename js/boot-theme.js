// Aplica el tema guardado antes del primer pintado. Script clásico (la CSP no permite scripts en línea).
try {
  var theme = localStorage.getItem('dashboard.theme');
  if (theme && /^[a-z-]+$/.test(theme)) document.documentElement.setAttribute('data-theme', theme);
} catch (e) {
  /* sin almacenamiento: se queda el tema por defecto */
}
