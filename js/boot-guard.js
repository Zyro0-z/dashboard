// Vigilante de arranque. Script CLÁSICO y mínimo (la CSP no permite scripts en línea y un módulo roto no puede avisar).
// Si main.js no termina de arrancar —un módulo que no carga (caché offline incompleta), una excepción al iniciar o
// más de 8 s sin `window.__booted`— muestra #boot-error («No se pudo cargar la app») en vez de dejar una pantalla
// vacía que parece una base de datos sin datos. main.js avisa con los eventos «app:booted» y «app:boot-failed».
(function () {
  var TIMEOUT_MS = 8000;
  window.__booted = false;

  function box() {
    return document.getElementById('boot-error');
  }

  function show() {
    if (window.__booted) return;
    var el = box();
    if (el) el.hidden = false;
  }

  function hide() {
    var el = box();
    if (el) el.hidden = true;
  }

  // Un <script type="module"> que no carga (o una de sus importaciones) lanza `error` en el propio elemento; no
  // burbujea, así que se escucha en captura.
  window.addEventListener(
    'error',
    function (event) {
      var target = event.target;
      if (target && target.tagName === 'SCRIPT') show();
    },
    true,
  );
  document.addEventListener('app:boot-failed', show);
  document.addEventListener('app:booted', function () {
    window.__booted = true;
    hide();
  });
  setTimeout(show, TIMEOUT_MS);

  // «Recargar»: con red, antes se descarta el Service Worker y su caché para que vuelva a instalarse completo;
  // sin red solo se recarga (borrar la caché offline lo empeoraría).
  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest && event.target.closest('#boot-error [data-role="reload"]');
    if (!button) return;
    var reload = function () {
      location.reload();
    };
    if (navigator.onLine === false || !('serviceWorker' in navigator) || !window.caches) {
      reload();
      return;
    }
    navigator.serviceWorker
      .getRegistrations()
      .then(function (list) {
        return Promise.all(list.map(function (r) { return r.unregister(); }));
      })
      .then(function () {
        return caches.keys();
      })
      .then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
      .then(reload, reload);
  });
})();
