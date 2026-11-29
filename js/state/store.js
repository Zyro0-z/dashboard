// Estado en memoria + acciones. La fuente de verdad es IndexedDB; tras cada escritura se recarga todo
// (volumen pequeño) y se notifica a los suscriptores.

import { DEFAULT_PREFS } from '../lib/constants.js';
import { filterByTerm } from '../lib/schedule.js';
import { loadPrefs, savePref, savePrefs, writeGymUrlFromRemote } from '../db/prefs.js';
import * as repo from '../db/repo.js';
import { now } from '../lib/clock.js';
import { startOfMonth } from '../lib/dates.js';

export const state = {
  subjects: [],
  blocks: [],
  exceptions: [],
  milestones: [],
  gymRoutine: [],
  gymLog: [],
  prefs: { ...DEFAULT_PREFS },
  ui: {
    selectedDate: now().date,
    calMonth: startOfMonth(now().date),
    filterTypes: new Set(),
    filterSubjects: new Set(),
  },
};

const listeners = new Set();
const mutationListeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Avisa de cambios LOCALES de datos sincronizables (no de los aplicados desde la nube). */
export function onMutation(fn) {
  mutationListeners.add(fn);
  return () => mutationListeners.delete(fn);
}

async function mutated() {
  await refresh();
  for (const fn of mutationListeners) fn();
}

function notify() {
  for (const fn of listeners) fn();
}

export async function init() {
  state.prefs = loadPrefs();
  await repo.purgeExpiredTombstones();
  await refresh();
}

export async function refresh() {
  Object.assign(state, await repo.loadAll());
  notify();
}

/** Vista derivada: todo lo filtrado por el cuatrimestre activo, listo para las vistas. */
export function context() {
  const term = state.prefs.activeTerm;
  const termSubjects = state.subjects.filter((s) => s.term === term);
  return {
    term,
    subjects: state.subjects,
    subjectsById: new Map(state.subjects.map((s) => [s.id, s])),
    termSubjects,
    blocks: filterByTerm(state.blocks, state.subjects, term),
    exceptions: state.exceptions,
    milestones: filterByTerm(state.milestones, state.subjects, term),
    gymRoutine: state.gymRoutine,
    gymDone: new Set(state.gymLog.filter((g) => g.done).map((g) => g.date)),
  };
}

// ---------- Acciones de datos ----------

export async function saveSubject(subject) {
  await repo.put('subjects', subject);
  await mutated();
}
export async function deleteSubject(id) {
  await repo.removeSubjectCascade(id);
  await mutated();
}

export async function saveBlock(block) {
  await repo.put('blocks', block);
  await mutated();
}
export async function deleteBlock(id) {
  await repo.removeBlockCascade(id);
  await mutated();
}

export async function saveException(exception) {
  await repo.put('exceptions', exception);
  await mutated();
}
export async function deleteException(id) {
  await repo.remove('exceptions', id);
  await mutated();
}

export async function saveMilestone(milestone) {
  await repo.put('milestones', milestone);
  await mutated();
}
export async function deleteMilestone(id) {
  await repo.remove('milestones', id);
  await mutated();
}

export async function saveGymDay(entry) {
  await repo.put('gymRoutine', entry);
  await mutated();
}

export async function setGymDone(date, done) {
  if (done) await repo.put('gymLog', { date, done: true });
  else await repo.remove('gymLog', date);
  await mutated();
}

/** Sustituye todos los datos (importación / ejemplo). `prefsPatch` se mezcla con las preferencias actuales. */
export async function replaceData(data, prefsPatch = {}) {
  await repo.replaceAll(data);
  state.prefs = { ...state.prefs, ...prefsPatch };
  savePrefs(state.prefs);
  await mutated();
}

/** Vacía los datos y la URL del gimnasio; conserva tema, cuatrimestre y objetivos. */
export async function clearData() {
  await repo.clearAll();
  state.prefs = { ...state.prefs, gymUrl: '' };
  savePrefs(state.prefs);
  await mutated();
}

// ---------- Preferencias ----------

export function setPref(key, value) {
  state.prefs = { ...state.prefs, [key]: value };
  savePref(key, value);
  notify();
  if (key === 'gymUrl') for (const fn of mutationListeners) fn();
}

/** Aplica la URL del gimnasio recibida de la nube (no cuenta como mutación local). */
export function applyRemoteGymUrl(value, updatedAt) {
  state.prefs = { ...state.prefs, gymUrl: value };
  writeGymUrlFromRemote(value, updatedAt);
  notify();
}

// ---------- Estado de UI (no persistente) ----------

export function setUi(patch) {
  Object.assign(state.ui, patch);
  notify();
}
