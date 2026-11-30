// Service Worker: precache del app shell + stale-while-revalidate para TODO lo same-origin.
//
// Por qué SWR y no cache-first: el diseño (styles/*, assets/*) cambia sin tocar este archivo;
// con cache-first y lista fija el iPhone serviría estilos viejos para siempre.
// GitHub Pages sirve con max-age=600, así que la revalidación salta la caché HTTP (cache: 'no-cache')
// y el precache de install usa cache: 'reload'.
//
// Todas las rutas son relativas al scope del SW (GitHub Pages en subruta).
// Subir CACHE_VERSION solo hace falta si cambia la lista PRECACHE o se quiere purgar todo.

const CACHE_VERSION = 'v4';
const CACHE = `panel-shell-${CACHE_VERSION}`;

const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './styles/tokens.css',
  './styles/layout.css',
  './styles/components.css',
  './styles/debug.css',
  './assets/icons.svg',
  './assets/icons/icon-180.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './js/boot-theme.js',
  './js/boot-guard.js',
  './js/main.js',
  './js/seed.js',
  './js/db/db.js',
  './js/db/persistence.js',
  './js/db/prefs.js',
  './js/db/repo.js',
  './js/lib/archive.js',
  './js/lib/backup.js',
  './js/lib/base64.js',
  './js/lib/calendar.js',
  './js/lib/categories.js',
  './js/lib/clock.js',
  './js/lib/constants.js',
  './js/lib/dates.js',
  './js/lib/errorlog.js',
  './js/lib/storageinfo.js',
  './js/lib/fieldmap.js',
  './js/lib/format.js',
  './js/lib/grades.js',
  './js/lib/gym.js',
  './js/lib/ics.js',
  './js/lib/ids.js',
  './js/lib/merge.js',
  './js/lib/migrate.js',
  './js/lib/model.js',
  './js/lib/schedule.js',
  './js/lib/events.js',
  './js/lib/holidays.js',
  './js/lib/icsimport.js',
  './js/lib/icsparse.js',
  './js/lib/periods.js',
  './js/lib/search.js',
  './js/lib/stats.js',
  './js/lib/syncstate.js',
  './js/lib/templates.js',
  './js/lib/trash.js',
  './js/lib/timeline.js',
  './js/lib/urgency.js',
  './js/state/day.js',
  './js/state/store.js',
  './js/state/tabsync.js',
  './js/sync/engine.js',
  './js/sync/errors.js',
  './js/sync/github.js',
  './js/sync/local.js',
  './js/sync/service.js',
  './js/ui/chips.js',
  './js/ui/daylist.js',
  './js/ui/dom.js',
  './js/ui/guard.js',
  './js/ui/icons.js',
  './js/ui/share.js',
  './js/ui/sheets.js',
  './js/ui/tabs.js',
  './js/ui/toast.js',
  './js/ui/viewport.js',
  './js/views/calendar.js',
  './js/views/diagnostics.js',
  './js/views/archive.js',
  './js/views/forms.js',
  './js/views/holidays.js',
  './js/views/periods.js',
  './js/views/search.js',
  './js/views/icsimport.js',
  './js/views/openers.js',
  './js/views/quickadd.js',
  './js/views/radar.js',
  './js/views/settings.js',
  './js/views/sync.js',
  './js/views/today.js',
  './js/lib/layout.js',
  './js/ui/layout.js',
  './js/views/detail.js',
  './js/lib/shortcuts.js',
  './js/ui/shortcuts.js',
  './js/lib/weekview.js',
  './js/lib/gestures.js',
  './js/ui/eventactions.js',
  './js/ui/sheetdrag.js',
  './js/ui/swipe.js',
  './js/ui/pullsync.js',
  './js/lib/appearance.js',
  './js/ui/appearance.js',
  './js/lib/onboarding.js',
  './js/views/onboarding.js',
  './js/lib/summary.js',
  './js/lib/charts.js',
  './js/ui/charts.js',
  './js/ui/emptystates.js',
  './js/lib/shapes.js',
  './js/lib/quickparse.js',
  './js/views/naturaladd.js',
];

const scopeUrl = new URL(self.registration.scope);
const ROOT = new URL('./', scopeUrl).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // cache: 'reload' ignora la caché HTTP (max-age=600 de GitHub Pages).
      await Promise.all(
        PRECACHE.map(async (path) => {
          const response = await fetch(new Request(path, { cache: 'reload' }));
          if (!response.ok) throw new Error(`Precache fallido: ${path} (${response.status})`);
          await cache.put(new URL(path, scopeUrl).href, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // lo externo (p. ej. la app de gimnasio) no se intercepta
  event.respondWith(staleWhileRevalidate(event, request));
});

/** Clave de caché: las navegaciones (con ?now=…) comparten la entrada del shell. */
function cacheKeyFor(request) {
  return request.mode === 'navigate' ? ROOT : request.url;
}

/** ¿Cambió el contenido? Compara ETag / Last-Modified (los sirve GitHub Pages). */
function changed(oldResponse, newResponse) {
  if (!oldResponse) return false;
  for (const header of ['etag', 'last-modified']) {
    const a = oldResponse.headers.get(header);
    const b = newResponse.headers.get(header);
    if (a && b) return a !== b;
  }
  return false;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(CACHE);
  const key = cacheKeyFor(request);
  const cached = await cache.match(key);

  const revalidate = (async () => {
    // Para navegaciones se pide la URL del shell sin query; para el resto, la petición original.
    const response = await fetch(request.mode === 'navigate' ? key : request, { cache: 'no-cache' });
    if (response.ok) {
      await cache.put(key, response.clone());
      if (changed(cached, response)) notifyClients(request.url);
    }
    return response;
  })();

  if (cached) {
    event.waitUntil(revalidate.catch(() => {}));
    return cached;
  }

  try {
    return await revalidate;
  } catch {
    if (request.mode === 'navigate') {
      const shell = await cache.match(new URL('./index.html', scopeUrl).href);
      if (shell) return shell;
    }
    return new Response('Sin conexión', { status: 503, statusText: 'Sin conexión', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function notifyClients(url) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: 'asset-updated', url });
}
