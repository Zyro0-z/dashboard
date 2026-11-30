// Arranque de la app.

import { isSimulated, now } from './lib/clock.js';
import * as store from './state/store.js';
import { onDbUnavailable } from './db/db.js';
import { ensurePersistence } from './db/persistence.js';
import { byId, role } from './ui/dom.js';
import { installGlobalErrorHandlers, reportError } from './ui/guard.js';
import { hydrateIcons } from './ui/icons.js';
import { initSheets } from './ui/sheets.js';
import { initViewport } from './ui/viewport.js';
import { currentView, initTabs } from './ui/tabs.js';
import { showToast } from './ui/toast.js';
import {
  initActivityForm, initBlockForm, initCategoryForm, initEventForm, initExceptionForm, initSubjectForm,
} from './views/forms.js';
import { initArchive } from './views/archive.js';
import { initHolidays } from './views/holidays.js';
import { initSearch } from './views/search.js';
import { initPeriodForm } from './views/periods.js';
import { initIcsImport } from './views/icsimport.js';
import { openers } from './views/openers.js';
import { initNaturalAdd } from './views/naturaladd.js';
import { initQuickAdd } from './views/quickadd.js';
import { startSync } from './sync/service.js';
import { initCalendar, renderCalendar } from './views/calendar.js';
import { initRadar, renderRadar } from './views/radar.js';
import { initDiagnostics } from './views/diagnostics.js';
import { initSettings, renderSettings, resetSettings } from './views/settings.js';
import { initSync } from './views/sync.js';
import { initToday, renderToday } from './views/today.js';
import { initDetail, renderDetail } from './views/detail.js';
import { initLayout, isRegular, onLayoutChange } from './ui/layout.js';
import { initShortcuts } from './ui/shortcuts.js';
import { finishLoading, initEmptyActions } from './ui/emptystates.js';
import { initOnboarding, maybeShowOnboarding } from './views/onboarding.js';
import { initPullSync } from './ui/pullsync.js';
import { applyAppearance, initAppearance } from './ui/appearance.js';
import { initSheetDrag } from './ui/sheetdrag.js';

const RENDERERS = {
  today: renderToday,
  calendar: renderCalendar,
  radar: renderRadar,
  settings: renderSettings,
};
const REFRESH_MS = 30_000;

/** Vistas con datos desactualizados (se repintan al mostrarlas). */
const dirty = new Set(Object.keys(RENDERERS));
/** Qué se pintó por última vez en cada vista: versión de los datos + minuto. Si no cambia, no se repinta. */
const painted = new Map();
let dataVersion = 0;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Repinta conservando el foco: si el elemento enfocado se sustituye, se enfoca el que ocupa su mismo lugar (CC-009). */
function renderView(view) {
  dirty.delete(view);
  const panel = byId(`panel-${view}`);
  const active = document.activeElement;
  const index = active && panel.contains(active) ? [...panel.querySelectorAll(FOCUSABLE)].indexOf(active) : -1;
  RENDERERS[view]();
  if (isRegular()) renderDetail();
  painted.set(view, `${dataVersion}|${now().date}T${now().time}`);
  if (index >= 0 && !active.isConnected) [...panel.querySelectorAll(FOCUSABLE)][index]?.focus({ preventScroll: true });
}


function applyDatasetState() {
  const { subjects, events, activities } = store.state;
  const empty = subjects.length === 0 && events.length === 0 && activities.length === 0;
  byId('app').dataset.dataset = empty ? 'empty' : 'filled';
}

function onStoreChange() {
  dataVersion += 1;
  applyAppearance(store.state.prefs.theme);
  applyDatasetState();
  for (const view of Object.keys(RENDERERS)) dirty.add(view);
  renderView(currentView());
  finishLoading();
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
  if (view === 'settings') return; // en Ajustes no se repinta para no interrumpir la edición
  // Solo si cambió el minuto mostrado o los datos (antes se repintaba cada 30 s y se perdía el foco del teclado).
  if (painted.get(view) !== `${dataVersion}|${now().date}T${now().time}`) renderView(view);
}

async function boot() {
  installGlobalErrorHandlers();
  onDbUnavailable((error) => {
    reportError('base de datos', error);
    showToast('No se puede guardar. Recarga la app.', {
      kind: 'error',
      ms: 0,
      action: { label: 'Recargar', onClick: () => location.reload() },
    });
  });

  // Pide almacenamiento persistente (evita que iOS/Safari purgue los datos).
  ensurePersistence();

  hydrateIcons(document);
  initLayout();
  onLayoutChange(() => renderDetail());
  setupSimClock();
  initSheets();
  initSheetDrag();
  initPullSync();

  initViewport();

  openers.event = initEventForm();
  openers.subject = initSubjectForm();
  openers.block = initBlockForm();
  openers.activity = initActivityForm();
  openers.exception = initExceptionForm();
  openers.category = initCategoryForm();
  openers.icsImport = initIcsImport();
  openers.holidays = initHolidays();
  openers.quickAdd = initQuickAdd();
  openers.naturalAdd = initNaturalAdd();
  initSearch();
  initPeriodForm();
  initArchive();

  initTabs(
    (view, changed) => {
      if (changed && store.state.ui.detail) store.setUi({ detail: null });
      if (dirty.has(view)) renderView(view);
      else if (isRegular()) renderDetail();
    },
    { reselect: (view) => view === 'settings' && resetSettings() },
  );
  initToday();
  initDetail();
  initShortcuts();
  initCalendar();
  initRadar();
  initSettings();
  initAppearance(() => store.state.prefs.theme);
  initOnboarding();
  initEmptyActions();
  initDiagnostics();
  initSync();

  try {
    await store.init();
  } catch (error) {
    console.error(error);
    showToast('No se pudo abrir el almacenamiento local.', { kind: 'error', ms: 8000 });
  }
  store.startTabSync();
  store.subscribe(onStoreChange);
  onStoreChange();
  maybeShowOnboarding();

  setInterval(tick, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      for (const view of Object.keys(RENDERERS)) dirty.add(view);
      tick();
    }
  });

  startSync();
  setupServiceWorker();
  document.dispatchEvent(new Event('app:booted'));
}

boot().catch((error) => {
  console.error(error);
  document.body.dataset.bootError = 'true';
  document.dispatchEvent(new Event('app:boot-failed'));
});
