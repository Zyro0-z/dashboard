// Estado en memoria + acciones. La fuente de verdad es IndexedDB; tras cada escritura se recarga todo
// (volumen pequeño) y se notifica a los suscriptores.

import { DEFAULT_PREFS } from '../lib/constants.js';
import { categoryMap, sortCategories } from '../lib/categories.js';
import { filterByTerm, filterEventsByTerm } from '../lib/schedule.js';
import { loadPrefs, savePref, savePrefs, writeGymUrlFromRemote } from '../db/prefs.js';
import * as repo from '../db/repo.js';
import { now, nowMs } from '../lib/clock.js';
import { newId } from '../lib/ids.js';
import { attendanceKey } from '../lib/model.js';
import { startOfMonth } from '../lib/dates.js';
import { createTabSync } from './tabsync.js';
import {
  buildArchiveBody, buildArchiveRecord, countSelection, defaultLabel, fitsLimit, selectForArchive, totalCount,
} from '../lib/archive.js';
import { TRASH_STORES, entrySnapshot, trashEntries } from '../lib/trash.js';

export const state = {
  subjects: [],
  blocks: [],
  activities: [],
  exceptions: [],
  events: [],
  categories: [],
  gymRoutine: [],
  gymLog: [],
  templates: [],
  examPeriods: [],
  attendance: [],
  archives: [],
  prefs: { ...DEFAULT_PREFS },
  ui: {
    selectedDate: now().date,
    calMonth: startOfMonth(now().date),
    filterCategories: new Set(),
    filterSubjects: new Set(),
    radarAll: false, // «Ver todos» en Próximos (solo durante la sesión)
    backupAt: null, // se actualiza al exportar una copia (para refrescar el aviso de Hoy)
    radarScope: 'dated', // 'dated' | 'inbox' (eventos sin fecha)
    lastCategoryId: null,
    detail: null, // escritorio: { kind: 'event', event } = evento mostrado en #detail-pane; null = el día
    calView: 'month', // 'month' | 'week' (solo durante la sesión)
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

let tabs = { notify() {} };

/** Activa el aviso entre pestañas: los cambios de otra pestaña refrescan esta. Llamar una vez al arrancar. */
export function startTabSync(Channel) {
  tabs.close?.();
  tabs = createTabSync({ onChange: () => refresh().catch((error) => console.error(error)), Channel });
  return tabs;
}

async function mutated() {
  await refresh();
  tabs.notify();
  for (const fn of mutationListeners) fn();
}

/** Tras aplicar datos llegados de la nube: refresca y avisa a las demás pestañas (no cuenta como mutación local). */
export async function afterRemoteApply() {
  await refresh();
  tabs.notify();
}

function notify() {
  for (const fn of listeners) fn();
}

export async function init() {
  state.prefs = loadPrefs();
  await repo.purgeExpiredTombstones();
  await refresh();
}

/** Copias guardadas antes de migrar el esquema (la más reciente primero; vacío si ya se sincronizó). */
export const loadPreMigrationBackups = () => repo.listPreMigrationBackups();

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
    activities: state.activities,
    exceptions: state.exceptions,
    events: filterEventsByTerm(state.events, state.subjects, term),
    categories: sortCategories(state.categories),
    categoriesById: categoryMap(state.categories),
    gymRoutine: state.gymRoutine,
    gymDone: new Set(state.gymLog.filter((g) => g.done).map((g) => g.date)),
    gymLog: state.gymLog,
    templates: state.templates,
    examPeriods: state.examPeriods,
    attendance: state.attendance,
    archives: state.archives,
  };
}

// ---------- Acciones de datos ----------
// Los `deleteX` devuelven una función `undo()` asíncrona que restaura lo borrado (los tombstones lo permiten:
// la restauración se vuelve a escribir con un sello mayor y se propaga a la nube).

const snapshotOf = (parts) => structuredClone(parts);

function undoer(snapshot) {
  return async () => {
    await repo.restore(snapshot);
    await mutated();
  };
}

export async function saveSubject(subject) {
  await repo.put('subjects', subject);
  await mutated();
}
export async function deleteSubject(id) {
  const blocks = state.blocks.filter((b) => b.subjectId === id);
  const blockIds = new Set(blocks.map((b) => b.id));
  const snapshot = snapshotOf({
    subjects: state.subjects.filter((s) => s.id === id),
    blocks,
    exceptions: state.exceptions.filter((x) => blockIds.has(x.blockId)),
    events: state.events.filter((m) => m.subjectId === id),
  });
  await repo.removeSubjectCascade(id);
  await mutated();
  return undoer(snapshot);
}

export async function saveBlock(block) {
  await repo.put('blocks', block);
  await mutated();
}
export async function deleteBlock(id) {
  const snapshot = snapshotOf({
    blocks: state.blocks.filter((b) => b.id === id),
    exceptions: state.exceptions.filter((x) => x.blockId === id),
  });
  await repo.removeBlockCascade(id);
  await mutated();
  return undoer(snapshot);
}

export async function saveException(exception) {
  await repo.put('exceptions', exception);
  await mutated();
}
/** Alta de festivos precargados. `undo()` los vuelve a borrar. */
export async function addHolidays(exceptions) {
  await repo.putMany('exceptions', exceptions);
  await mutated();
  const snapshot = snapshotOf({ exceptions });
  return async () => {
    await repo.kill(snapshot);
    await mutated();
  };
}

export async function deleteException(id) {
  const snapshot = snapshotOf({ exceptions: state.exceptions.filter((x) => x.id === id) });
  await repo.remove('exceptions', id);
  await mutated();
  return undoer(snapshot);
}

export async function saveActivity(activity) {
  await repo.put('activities', activity);
  await mutated();
}
export async function deleteActivity(id) {
  const snapshot = snapshotOf({
    activities: state.activities.filter((a) => a.id === id),
    exceptions: state.exceptions.filter((x) => x.activityId === id),
  });
  await repo.removeActivityCascade(id);
  await mutated();
  return undoer(snapshot);
}

export async function saveEvent(event) {
  await repo.put('events', event);
  await mutated();
}
export async function deleteEvent(id) {
  const snapshot = snapshotOf({
    events: state.events.filter((m) => m.id === id),
    exceptions: state.exceptions.filter((x) => x.eventId === id),
  });
  await repo.removeEventCascade(id);
  await mutated();
  return undoer(snapshot);
}

/**
 * Cambia solo el estado de un evento. Devuelve `undo()`, que restaura el estado anterior (y vuelve a sellar).
 * Con `occurrenceDate` (fecha original de una ocurrencia de un evento recurrente) solo marca esa ocurrencia: «hecha» es
 * una excepción `done`; cualquier otro estado la quita. El evento base no cambia.
 */
export async function setEventStatus(id, status, occurrenceDate = null) {
  const current = state.events.find((m) => m.id === id);
  if (!current) return async () => {};
  if (occurrenceDate) {
    const existing = state.exceptions.find((x) => x.eventId === id && x.date === occurrenceDate && x.kind === 'done');
    if (status === 'done' && !existing) {
      const created = {
        id: newId('x'), eventId: id, date: occurrenceDate, kind: 'done', blockId: null, activityId: null, toDate: null, room: '', start: '', end: '', label: '',
      };
      await saveException(created);
      return async () => { await deleteException(created.id); };
    }
    if (status !== 'done' && existing) {
      await deleteException(existing.id);
      return async () => { await saveException({ ...existing }); };
    }
    return async () => {};
  }
  const previous = current.status;
  await saveEvent({ ...current, status });
  return async () => {
    const latest = state.events.find((m) => m.id === id);
    if (latest) await saveEvent({ ...latest, status: previous });
  };
}

/** Salta UNA ocurrencia de un evento recurrente (excepción `cancel` por fecha original). Devuelve `undo()`. */
export async function skipOccurrence(id, baseDate) {
  const created = {
    id: newId('x'), eventId: id, date: baseDate, kind: 'cancel', blockId: null, activityId: null, toDate: null, room: '', start: '', end: '', label: '',
  };
  await saveException(created);
  return async () => {
    await deleteException(created.id);
  };
}

export async function savePeriod(period) {
  await repo.put('examPeriods', period);
  await mutated();
}
export async function deletePeriod(id) {
  const snapshot = snapshotOf({ examPeriods: state.examPeriods.filter((p) => p.id === id) });
  await repo.remove('examPeriods', id);
  await mutated();
  return undoer(snapshot);
}

/** Marca asistencia a una clase (true = asistí, false = falté, null = quitar la marca). */
export async function setAttendance({ blockId, subjectId, date }, attended) {
  const key = attendanceKey(blockId, date);
  if (attended === null) await repo.remove('attendance', key);
  else await repo.put('attendance', { key, blockId, subjectId, date, attended });
  await mutated();
}

export async function saveTemplate(template) {
  await repo.put('templates', template);
  await mutated();
}
export async function deleteTemplate(id) {
  const snapshot = snapshotOf({ templates: state.templates.filter((t) => t.id === id) });
  await repo.remove('templates', id);
  await mutated();
  return undoer(snapshot);
}

/** Importa eventos (con sus excepciones por ocurrencia). `undo()` los vuelve a borrar. */
export async function importEvents(items) {
  const events = items.map((i) => i.event);
  const exceptions = items.flatMap((i) => i.exceptions);
  await repo.putMany('events', events);
  await repo.putMany('exceptions', exceptions);
  await mutated();
  const snapshot = snapshotOf({ events, exceptions });
  return async () => {
    await repo.kill(snapshot);
    await mutated();
  };
}

// ---------- Archivo de histórico ----------

/** Vista previa de lo que entraría en un archivo: { counts, total, label, bytes?, fits }. */
export function previewArchive(spec) {
  const selection = selectForArchive(state, spec);
  const id = 'preview';
  const body = buildArchiveBody({ id, label: '', scope: spec.scope, createdAt: 0 }, selection);
  return { counts: countSelection(selection), total: totalCount(selection), label: defaultLabel(spec, selection, now().date), fits: fitsLimit(body) };
}

/** Archiva lo elegido: guarda el índice y el contenido y deja tombstones delgados en su lugar (una transacción). */
export async function archiveSelection(spec) {
  const selection = selectForArchive(state, spec);
  if (totalCount(selection) === 0) throw new Error('No hay nada que archivar.');
  const id = newId('ar');
  const createdAt = nowMs();
  const label = defaultLabel(spec, selection, now().date);
  const body = buildArchiveBody({ id, label, scope: spec.scope, createdAt }, selection);
  if (!fitsLimit(body)) throw new Error('El archivo es demasiado grande. Elige un periodo menor.');
  const record = buildArchiveRecord({ id, label, spec, createdAt }, selection, body);
  const count = await repo.archiveRecords({ archive: record, body });
  await mutated();
  return { id, count };
}

/** Ids de archivos cuyo contenido está en este dispositivo. */
export async function archiveBodyIds() {
  return (await repo.listArchiveBodies()).map((b) => b.id);
}

/** Devuelve un archivo a los datos vivos. */
export async function unarchive(id) {
  const restored = await repo.restoreArchive(id);
  await mutated();
  return restored;
}

/** Elimina un archivo (índice y contenido de este dispositivo). Irreversible desde la app. */
export async function removeArchive(id) {
  await repo.deleteArchive(id);
  await mutated();
}

export async function saveCategory(category) {
  await repo.put('categories', category);
  await mutated();
}
/** Borra una categoría; `reassignTo` (id) recoloca antes sus eventos y actividades. */
export async function deleteCategory(id, reassignTo = null) {
  const snapshot = snapshotOf({
    categories: state.categories.filter((c) => c.id === id),
    events: reassignTo ? state.events.filter((m) => m.categoryId === id) : [],
    activities: reassignTo ? state.activities.filter((a) => a.categoryId === id) : [],
    templates: reassignTo ? state.templates.filter((t) => t.categoryId === id) : [],
  });
  await repo.removeCategory(id, reassignTo);
  await mutated();
  return async () => {
    await repo.restore({ categories: snapshot.categories });
    // Los recolocados siguen vivos (no hay tombstone que superar): se les devuelve su categoría original.
    await repo.putMany('events', snapshot.events);
    await repo.putMany('activities', snapshot.activities);
    await repo.putMany('templates', snapshot.templates);
    await mutated();
  };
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

// ---------- Papelera ----------

/** Entradas de la papelera (borrados de los últimos 90 días, con sus cascadas). */
export async function loadTrash() {
  return trashEntries(await repo.loadAllRaw(), nowMs());
}

/** Restaura una entrada con sus dependientes. Devuelve `undo()`: vuelve a borrarla. */
export async function restoreFromTrash(entry) {
  const snapshot = entrySnapshot(entry);
  await repo.restore(snapshot);
  await mutated();
  return async () => {
    await repo.kill(snapshot);
    await mutated();
  };
}

/** Vacía la papelera: ya no se puede restaurar nada (los borrados se siguen propagando). */
export async function emptyTrash() {
  const emptied = await repo.emptyTrash(TRASH_STORES);
  await mutated();
  return emptied;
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
