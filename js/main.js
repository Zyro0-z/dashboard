// Arranque de la app.

import { isSimulated, now } from './lib/clock.js';
import { THEMES } from './lib/constants.js';
import * as store from './state/store.js';
import { byId, role } from './ui/dom.js';
import { hydrateIcons } from './ui/icons.js';
import { initSheets } from './ui/sheets.js';
import { initViewport } from './ui/viewport.js';
import { currentView, initTabs } from './ui/tabs.js';
import { showToast } from './ui/toast.js';
import {
  initActivityForm, initBlockForm, initCategoryForm, initEventForm, initExceptionForm, initSubjectForm,
} from './views/forms.js';
import { openers } from './views/openers.js';
import { initQuickAdd } from './views/quickadd.js';
import { startSync } from './sync/service.js';
import { initCalendar, renderCalendar } from './views/calendar.js';
import { initRadar, renderRadar } from './views/radar.js';
import { initDiagnostics } from './views/diagnostics.js';
import { initSettings, renderSettings, resetSettings } from './views/settings.js';
import { initSync } from './views/sync.js';
import { initToday, renderToday } from './views/today.js';

const RENDERERS = {
  today: renderToday,
  calendar: renderCalendar,
  radar: renderRadar,
  settings: renderSettings,
};
const REFRESH_MS = 30_000;

/** Vistas con datos desactualizados (se repintan al mostrarlas). */
const dirty = new Set(Object.keys(RENDERERS));

function renderView(view) {
  dirty.delete(view);
  RENDERERS[view]();
}

function applyTheme() {
  const { theme } = store.state.prefs;
  if (THEMES.includes(theme) && document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme;
  }
}

function applyDatasetState() {
  const { subjects, events, activities } = store.state;
  const empty = subjects.length === 0 && events.length === 0 && activities.length === 0;
  byId('app').dataset.dataset = empty ? 'empty' : 'filled';
}

function onStoreChange() {
  applyTheme();
  applyDatasetState();
  for (const view of Object.keys(RENDERERS)) dirty.add(view);
  renderView(currentView());
}

function setupSimClock() {
  const chip = byId('sim-clock');
  chip.hidden = !isSimulated();
  if (isSimulated()) {
    const n = now();
    role(chip, 'value').textContent = `${n.date} ${n.time}`;
  }
}

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'asset-updated') byId('update-banner').hidden = false;
  });
  role(byId('update-banner'), 'reload').addEventListener('click', () => location.reload());
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((error) => {
    console.warn('No se pudo registrar el Service Worker:', error);
  });
}

function tick() {
  if (document.hidden) return;
  const view = currentView();
  if (view !== 'settings') renderView(view); // en Ajustes no se repinta para no interrumpir la edición
}

async function boot() {
  // Pide almacenamiento persistente (evita que iOS/Safari purgue los datos).
  navigator.storage?.persist?.().catch(() => {});

  hydrateIcons(document);
  setupSimClock();
  initSheets();

  initViewport();

  openers.event = initEventForm();
  openers.subject = initSubjectForm();
  openers.block = initBlockForm();
  openers.activity = initActivityForm();
  openers.exception = initExceptionForm();
  openers.category = initCategoryForm();

  initTabs(
    (view) => {
      if (dirty.has(view)) renderView(view);
    },
    { reselect: (view) => view === 'settings' && resetSettings() },
  );
  initQuickAdd();
  initToday();
  initCalendar();
  initRadar();
  initSettings();
  initDiagnostics();
  initSync();

  try {
    await store.init();
  } catch (error) {
    console.error(error);
    showToast('No se pudo abrir el almacenamiento local.', { kind: 'error', ms: 8000 });
  }
  store.subscribe(onStoreChange);
  onStoreChange();

  setInterval(tick, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      for (const view of Object.keys(RENDERERS)) dirty.add(view);
      tick();
    }
  });

  startSync();
  setupServiceWorker();
}

boot().catch((error) => {
  console.error(error);
  document.body.dataset.bootError = 'true';
});
