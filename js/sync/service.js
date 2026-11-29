// Servicio de sincronización de la app: conecta el motor con IndexedDB, la red y los disparadores.
//
// Disparadores: al abrir, visibilitychange→visible, evento `online`, 30 s (debounce) tras cada mutación local,
// subida inmediata al pasar a segundo plano (visibilitychange→hidden, solo con cambios pendientes), botón manual y
// cada 60 s mientras la app esté visible y con conexión.
// Con ?sync=idle|syncing|pending|offline|error la interfaz se SIMULA sin tocar la red ni el almacenamiento.

import { now, nowMs } from '../lib/clock.js';
import { parseSyncSim } from '../lib/syncstate.js';
import * as store from '../state/store.js';
import { createSyncEngine } from './engine.js';
import { SYNC_MESSAGES } from './errors.js';
import { createLocalAdapter } from './local.js';

const DEBOUNCE_MS = 30_000; // silencio tras la última edición (el motor además exige ≥ 60 s entre subidas automáticas)
const POLL_MS = 60_000;

const listeners = new Set();
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const emit = (state) => listeners.forEach((fn) => fn(state));

const simulated = parseSyncSim(typeof location !== 'undefined' ? location.search : '');

function localStamp() {
  const n = now();
  return `${n.date}T${n.time}`;
}

// ---------- Simulación de interfaz (sin red) ----------

function createSimulation(status) {
  const messages = {
    off: null,
    idle: { kind: 'info', text: 'Sincronizado.' },
    syncing: { kind: 'info', text: 'Sincronizando…' },
    pending: { kind: 'info', text: 'Hay cambios pendientes de sincronizar.' },
    offline: { kind: 'info', text: 'Sin conexión. Los cambios se subirán cuando vuelva la red.' },
    error: { kind: 'error', text: SYNC_MESSAGES.auth },
    conflict: { kind: 'error', text: SYNC_MESSAGES.conflict },
  };
  const state = {
    status,
    connected: status !== 'off',
    last: status === 'off' ? null : { date: now().date, time: now().time },
    message: messages[status],
    owner: status === 'off' ? '' : 'usuario',
    repo: status === 'off' ? '' : 'dashboard-data',
  };
  const notice = { ok: false, simulated: true, error: 'http' };
  return {
    simulated: true,
    getState: () => state,
    isConnected: () => state.connected,
    connect: async () => notice,
    syncNow: async () => notice,
    disconnect: () => {},
    hasPending: () => false,
    markDirty: () => {},
    refreshStatus: () => {},
  };
}

// ---------- Servicio real ----------

function createRealEngine() {
  const storage = {
    getItem(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* almacenamiento no disponible */
      }
    },
    removeItem(key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* almacenamiento no disponible */
      }
    },
  };
  const local = createLocalAdapter();
  return createSyncEngine({
    fetch: (...args) => globalThis.fetch(...args),
    storage,
    local,
    nowMs,
    localStamp,
    isOnline: () => navigator.onLine !== false,
    onChange: emit,
    onApplied: () => store.afterRemoteApply(),
    onSynced: () => local.afterSync(),
  });
}

const engine = simulated ? createSimulation(simulated) : createRealEngine();

export const sync = {
  simulated: Boolean(simulated),
  subscribe,
  getState: () => engine.getState(),
  isConnected: () => engine.isConnected(),
  hasPending: () => engine.hasPending(),
  connect: (options) => engine.connect(options),
  syncNow: (reason) => engine.syncNow(reason),
  disconnect: () => {
    engine.disconnect();
    if (simulated) emit(engine.getState());
  },
};

/** Registra los disparadores. Llamar una vez tras iniciar el store. */
export function startSync() {
  if (simulated) {
    emit(engine.getState());
    return;
  }

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => engine.syncNow('auto'), DEBOUNCE_MS);
  };

  store.onMutation(() => {
    engine.markDirty();
    if (engine.isConnected()) schedule();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) engine.syncNow('auto');
    else if (engine.hasPending()) engine.syncNow('flush'); // sube ya lo pendiente antes de que iOS suspenda la app
  });
  window.addEventListener('online', () => engine.syncNow('auto'));
  window.addEventListener('offline', () => engine.refreshStatus());
  setInterval(() => {
    if (!document.hidden && navigator.onLine !== false) engine.syncNow('auto');
  }, POLL_MS);

  emit(engine.getState());
  engine.syncNow('start');
}
