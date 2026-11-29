// Acceso a datos sobre IndexedDB. Todas las operaciones compuestas van en UNA transacción.
//
// Sincronización: cada escritura estampa `updatedAt` (nowMs) y borrar = tombstone (`deletedAt`), de modo
// que los borrados se propagan. Las lecturas normales (`loadAll`) devuelven solo registros vivos;
// `loadAllRaw` incluye los tombstones (lo usa la sincronización).

import { nowMs } from '../lib/clock.js';
import { BODY_KEYS, BODY_STORES, missingParents } from '../lib/archive.js';
import { KEY_FIELD, isTombstone, mergeRecord, nextStamp, purgeExpired, stableStringify, stampOf, tombstone } from '../lib/merge.js';
import { defaultCategories } from '../lib/categories.js';
import { DATA_STORES, PRE_MIGRATION_KEY, done, req, withDB } from './db.js';

const live = (records) => records.filter((r) => !isTombstone(r));

/** Marcas que solo tienen los tombstones: al devolver un registro a la vida desaparecen todas. */
const TOMBSTONE_FLAGS = ['deletedAt', 'archiveId', 'purged', 'bulk'];

/** Registro nuevo/actualizado: sello de ahora y sin marca de borrado. */
function stamped(value, at = nowMs()) {
  const rest = { ...value };
  for (const flag of TOMBSTONE_FLAGS) delete rest[flag];
  return { ...rest, updatedAt: at };
}

const tombstoneAt = (record, at, flags = null) => {
  const dead = tombstone(record, nextStamp(record, at));
  return flags ? { ...dead, ...flags } : dead;
};

/**
 * Tombstone «delgado»: solo la clave y los sellos (sin el contenido). Propaga el borrado igual que uno completo pero no
 * deja el registro en data.json ni se puede restaurar desde la papelera. Se usa al archivar y al vaciar la papelera.
 */
export function slimTombstone(store, record, at, flags = {}) {
  const key = KEY_FIELD[store];
  const stamp = nextStamp(record, at);
  return { [key]: record[key], deletedAt: stamp, updatedAt: stamp, ...flags };
}

async function readAll(storeNames) {
  return withDB(async (db) => {
    const tx = db.transaction(storeNames, 'readonly');
    const entries = await Promise.all(storeNames.map(async (name) => [name, await req(tx.objectStore(name).getAll())]));
    return Object.fromEntries(entries);
  });
}

/** Todos los registros, tombstones incluidos. */
export const loadAllRaw = () => readAll(DATA_STORES);

/** Solo registros vivos. */
export async function loadAll() {
  const raw = await loadAllRaw();
  return Object.fromEntries(Object.entries(raw).map(([name, records]) => [name, live(records)]));
}

export async function put(store, value) {
  return withDB(async (db) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const existing = await req(os.get(value[KEY_FIELD[store]]));
    const record = stamped(value, nextStamp(existing, nowMs()));
    os.put(record);
    await done(tx);
    return record;
  });
}

export async function putMany(store, values) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const v of values) {
      const existing = await req(os.get(v[KEY_FIELD[store]]));
      os.put(stamped(v, nextStamp(existing, at)));
    }
    await done(tx);
  });
}

/** Borra (tombstone) un registro por clave. */
export async function remove(store, key) {
  return withDB(async (db) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const existing = await req(os.get(key));
    if (existing && !isTombstone(existing)) os.put(tombstoneAt(existing, nowMs()));
    await done(tx);
  });
}

/** Tombstone de todos los vivos de un conjunto de registros (dentro de una transacción abierta). */
function killAll(os, records, at) {
  for (const record of records) if (!isTombstone(record)) os.put(tombstoneAt(record, at));
}

/** Borra una asignatura y TODO lo que depende de ella (clases, excepciones de esas clases y eventos con ella). */
export async function removeSubjectCascade(subjectId) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['subjects', 'blocks', 'exceptions', 'events', 'attendance'], 'readwrite');
    const blocks = await req(tx.objectStore('blocks').index('subjectId').getAll(subjectId));
    for (const block of blocks) {
      killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(block.id)), at);
    }
    killAll(tx.objectStore('blocks'), blocks, at);
    killAll(tx.objectStore('attendance'), await req(tx.objectStore('attendance').index('subjectId').getAll(subjectId)), at);
    const events = await req(tx.objectStore('events').index('subjectId').getAll(subjectId));
    await killEventExceptions(tx.objectStore('exceptions'), events.map((e) => e.id), at);
    killAll(tx.objectStore('events'), events, at);
    const subject = await req(tx.objectStore('subjects').get(subjectId));
    if (subject) killAll(tx.objectStore('subjects'), [subject], at);
    await done(tx);
  });
}

/** Borra una clase y sus excepciones. */
export async function removeBlockCascade(blockId) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['blocks', 'exceptions', 'attendance'], 'readwrite');
    killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(blockId)), at);
    killAll(tx.objectStore('attendance'), await req(tx.objectStore('attendance').index('blockId').getAll(blockId)), at);
    const block = await req(tx.objectStore('blocks').get(blockId));
    if (block) killAll(tx.objectStore('blocks'), [block], at);
    await done(tx);
  });
}

/** Tombstone de las excepciones (cancelar, mover, «hecha») de unos eventos recurrentes. */
async function killEventExceptions(os, eventIds, at) {
  if (!eventIds.length) return;
  const wanted = new Set(eventIds);
  killAll(os, (await req(os.getAll())).filter((x) => x.eventId && wanted.has(x.eventId)), at);
}

/** Borra un evento y las excepciones de sus ocurrencias. */
export async function removeEventCascade(eventId) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['events', 'exceptions'], 'readwrite');
    await killEventExceptions(tx.objectStore('exceptions'), [eventId], at);
    const event = await req(tx.objectStore('events').get(eventId));
    if (event) killAll(tx.objectStore('events'), [event], at);
    await done(tx);
  });
}

/** Borra una actividad recurrente y sus excepciones. */
export async function removeActivityCascade(activityId) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['activities', 'exceptions'], 'readwrite');
    const exceptions = (await req(tx.objectStore('exceptions').getAll())).filter((x) => x.activityId === activityId);
    killAll(tx.objectStore('exceptions'), exceptions, at);
    const activity = await req(tx.objectStore('activities').get(activityId));
    if (activity) killAll(tx.objectStore('activities'), [activity], at);
    await done(tx);
  });
}

/**
 * Borra una categoría. Si `reassignTo` se indica, los eventos y actividades que la usan pasan antes a esa otra
 * (todo en una transacción: o se hace entero o nada).
 */
export async function removeCategory(categoryId, reassignTo = null) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['categories', 'events', 'activities', 'templates'], 'readwrite');
    if (reassignTo) {
      for (const name of ['events', 'activities', 'templates']) {
        const os = tx.objectStore(name);
        for (const record of await req(os.index('categoryId').getAll(categoryId))) {
          if (!isTombstone(record)) os.put(stamped({ ...record, categoryId: reassignTo }, nextStamp(record, at)));
        }
      }
    }
    const category = await req(tx.objectStore('categories').get(categoryId));
    if (category) killAll(tx.objectStore('categories'), [category], at);
    await done(tx);
  });
}

/** Orden de restauración: los padres antes que los hijos. */
const RESTORE_ORDER = ['categories', 'subjects', 'activities', 'blocks', 'events', 'templates', 'examPeriods', 'exceptions', 'attendance', 'gymRoutine', 'gymLog'];

/**
 * Deshace un borrado: vuelve a escribir los registros de `snapshot` ({ store: [registro vivo previo] }) con un
 * sello MAYOR que el del tombstone (nextStamp), de modo que la restauración también se propaga a la nube.
 * Todo en una transacción; los que ya estén vivos de nuevo no se tocan.
 */
export async function restore(snapshot) {
  const at = nowMs();
  const names = RESTORE_ORDER.filter((name) => snapshot[name]?.length);
  if (!names.length) return;
  return withDB(async (db) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) {
      const os = tx.objectStore(name);
      for (const record of snapshot[name]) {
        const existing = await req(os.get(record[KEY_FIELD[name]]));
        if (existing && !isTombstone(existing)) continue;
        os.put(stamped(record, nextStamp(existing, at)));
      }
    }
    await done(tx);
  });
}

/**
 * Sustituye TODO el contenido por `data` en una sola transacción: lo importado recibe updatedAt = ahora;
 * lo que ya existía y no viene en `data` pasa a tombstone (marcado `bulk`: la papelera no lo lista, pero se conserva
 * 90 días como cualquier borrado). `data.archiveBodies` ([{id, body}]) sustituye al contenido local de los archivos; los
 * que ya no tienen índice se descartan.
 */
export async function replaceAll(data) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction([...DATA_STORES, 'archiveBodies'], 'readwrite');
    for (const name of DATA_STORES) {
      const os = tx.objectStore(name);
      const key = KEY_FIELD[name];
      const incoming = data[name] ?? [];
      const keep = new Set(incoming.map((r) => r[key]));
      const existing = await req(os.getAll());
      for (const record of existing) if (!keep.has(record[key]) && !isTombstone(record)) os.put(tombstoneAt(record, at, { bulk: true }));
      const previous = new Map(existing.map((r) => [r[key], r]));
      for (const record of incoming) os.put(stamped(record, nextStamp(previous.get(record[key]), at)));
    }
    const bodies = tx.objectStore('archiveBodies');
    const archiveIds = new Set((data.archives ?? []).map((a) => a.id));
    for (const entry of await req(bodies.getAll())) if (!archiveIds.has(entry.id)) bodies.delete(entry.id);
    for (const { id, body } of data.archiveBodies ?? []) if (archiveIds.has(id)) bodies.put({ id, body, uploaded: false });
    await done(tx);
  });
}

/** Borra todo (tombstones, para que la nube también se vacíe) y vuelve a crear las categorías por defecto. */
export async function clearAll() {
  await replaceAll({ categories: defaultCategories() });
}

// ---------- Copia previa a la migración (meta) ----------
// `preMigrationBackup` es la última; si una migración encontró otra aún sin sincronizar la dejó como
// `preMigrationBackup.<versión>`. Todas se conservan hasta la siguiente sincronización correcta.

const isPreMigrationKey = (key) => typeof key === 'string' && (key === PRE_MIGRATION_KEY || key.startsWith(`${PRE_MIGRATION_KEY}.`));

export async function readPreMigrationBackup() {
  return withDB(async (db) => {
    return (await req(db.transaction('meta', 'readonly').objectStore('meta').get(PRE_MIGRATION_KEY))) ?? null;
  });
}

/** Todas las copias previas conservadas (la más reciente primero). */
export async function listPreMigrationBackups() {
  return withDB(async (db) => {
    const all = await req(db.transaction('meta', 'readonly').objectStore('meta').getAll());
    return all.filter((entry) => isPreMigrationKey(entry.key)).sort((a, b) => b.createdAt - a.createdAt);
  });
}

export async function clearPreMigrationBackup() {
  return withDB(async (db) => {
    const tx = db.transaction('meta', 'readwrite');
    const os = tx.objectStore('meta');
    for (const entry of await req(os.getAll())) if (isPreMigrationKey(entry.key)) os.delete(entry.key);
    await done(tx);
  });
}

/**
 * Aplica un documento fusionado: por registro se conserva el de mayor updatedAt (en empate, el entrante),
 * de modo que una edición local hecha durante la sincronización nunca se pierde.
 * @returns {Promise<boolean>} true si cambió algo
 */
export async function applyDoc(doc) {
  return withDB(async (db) => {
    const tx = db.transaction(DATA_STORES, 'readwrite');
    let changed = false;
    for (const name of DATA_STORES) {
      const os = tx.objectStore(name);
      const key = KEY_FIELD[name];
      for (const incoming of doc[name] ?? []) {
        const existing = await req(os.get(incoming[key]));
        const chosen = mergeRecord(existing, incoming);
        if (existing && stableStringify(existing) === stableStringify(chosen)) continue;
        os.put(chosen);
        changed = true;
      }
    }
    await done(tx);
    return changed;
  });
}

/** Elimina físicamente los tombstones con más de 90 días. */
export async function purgeExpiredTombstones(now = nowMs()) {
  return withDB(async (db) => {
    const tx = db.transaction(DATA_STORES, 'readwrite');
    for (const name of DATA_STORES) {
      const os = tx.objectStore(name);
      const key = KEY_FIELD[name];
      const records = await req(os.getAll());
      const keep = new Set(purgeExpired(records, now).map((r) => r[key]));
      for (const record of records) if (!keep.has(record[key])) os.delete(record[key]);
    }
    await done(tx);
  });
}

// ---------- Papelera ----------

/** Vacía la papelera: los tombstones con contenido pasan a «delgados» (siguen propagando el borrado 90 días). */
export async function emptyTrash(stores) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(stores, 'readwrite');
    let emptied = 0;
    for (const name of stores) {
      const os = tx.objectStore(name);
      for (const record of await req(os.getAll())) {
        if (!isTombstone(record) || record.purged || record.archiveId) continue;
        os.put(slimTombstone(name, record, at, { purged: true }));
        emptied += 1;
      }
    }
    await done(tx);
    return emptied;
  });
}

/** Vuelve a borrar (tombstone) lo de un snapshot: es el «deshacer» de una restauración de la papelera. */
export async function kill(snapshot) {
  const at = nowMs();
  const names = Object.keys(snapshot).filter((name) => snapshot[name]?.length);
  if (!names.length) return;
  return withDB(async (db) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) {
      const os = tx.objectStore(name);
      for (const record of snapshot[name]) {
        const existing = await req(os.get(record[KEY_FIELD[name]]));
        if (existing && !isTombstone(existing)) os.put(tombstoneAt(existing, at));
      }
    }
    await done(tx);
  });
}

// ---------- Archivo ----------

export async function getArchiveBody(id) {
  return withDB(async (db) => (await req(db.transaction('archiveBodies', 'readonly').objectStore('archiveBodies').get(id))) ?? null);
}

export async function listArchiveBodies() {
  return withDB(async (db) => req(db.transaction('archiveBodies', 'readonly').objectStore('archiveBodies').getAll()));
}

/** Guarda el contenido de un archivo bajado de la nube (`uploaded` = ya está en la nube). */
export async function putArchiveBody({ id, body, uploaded }) {
  return withDB(async (db) => {
    const tx = db.transaction('archiveBodies', 'readwrite');
    tx.objectStore('archiveBodies').put({ id, body, uploaded: Boolean(uploaded) });
    await done(tx);
  });
}

export async function markArchiveUploaded(id) {
  return withDB(async (db) => {
    const tx = db.transaction('archiveBodies', 'readwrite');
    const os = tx.objectStore('archiveBodies');
    const entry = await req(os.get(id));
    if (entry) os.put({ ...entry, uploaded: true });
    await done(tx);
  });
}

/**
 * Archiva: guarda el índice y el contenido y sustituye los registros archivados por tombstones delgados
 * ({clave, sellos, archiveId}). Una transacción: o se hace todo o nada. Si algún registro cambió desde que se eligió
 * (otra pestaña, la sincronización), se aborta sin tocar nada.
 */
export async function archiveRecords({ archive, body, uploaded = false }) {
  const at = nowMs();
  return withDB(async (db) => {
    const stores = BODY_STORES;
    const tx = db.transaction([...stores, 'archives', 'archiveBodies'], 'readwrite');
    const plan = [];
    for (const name of stores) {
      const os = tx.objectStore(name);
      for (const record of body[name]) {
        const existing = await req(os.get(record[BODY_KEYS[name]]));
        if (!existing || isTombstone(existing) || stampOf(existing) !== stampOf(record)) {
          tx.abort();
          throw new Error('Los datos han cambiado mientras se archivaban.');
        }
        plan.push([os, slimTombstone(name, existing, at, { archiveId: archive.id })]);
      }
    }
    for (const [os, dead] of plan) os.put(dead);
    tx.objectStore('archives').put(stamped(archive, at));
    tx.objectStore('archiveBodies').put({ id: archive.id, body, uploaded });
    await done(tx);
    return plan.length;
  });
}

/** Desarchiva: devuelve el contenido a los stores vivos (sello nuevo) y retira el archivo (índice en tombstone, contenido local fuera). */
export async function restoreArchive(id) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction([...BODY_STORES, 'archives', 'archiveBodies'], 'readwrite');
    const entry = await req(tx.objectStore('archiveBodies').get(id));
    const index = await req(tx.objectStore('archives').get(id));
    if (!entry) {
      tx.abort();
      throw new Error('El contenido del archivo no está en este dispositivo.');
    }
    const liveState = {
      subjects: await req(tx.objectStore('subjects').getAll()),
      blocks: await req(tx.objectStore('blocks').getAll()),
    };
    if (missingParents(entry.body, liveState).length) {
      tx.abort();
      throw new Error('Falta algo de lo que depende este archivo.');
    }
    let restored = 0;
    for (const name of BODY_STORES) {
      const os = tx.objectStore(name);
      for (const record of entry.body[name]) {
        const existing = await req(os.get(record[BODY_KEYS[name]]));
        if (existing && !isTombstone(existing)) continue;
        os.put(stamped(record, nextStamp(existing, at)));
        restored += 1;
      }
    }
    if (index && !isTombstone(index)) tx.objectStore('archives').put(tombstoneAt(index, at));
    tx.objectStore('archiveBodies').delete(id);
    await done(tx);
    return restored;
  });
}

/** Quita el contenido local de archivos que ya no existen en el índice (restaurados o eliminados desde otro dispositivo). */
export async function pruneArchiveBodies() {
  return withDB(async (db) => {
    const tx = db.transaction(['archives', 'archiveBodies'], 'readwrite');
    const live = new Set((await req(tx.objectStore('archives').getAll())).filter((a) => !isTombstone(a)).map((a) => a.id));
    const bodies = tx.objectStore('archiveBodies');
    for (const entry of await req(bodies.getAll())) if (!live.has(entry.id) && entry.uploaded) bodies.delete(entry.id);
    await done(tx);
  });
}

/** Elimina un archivo y su contenido de este dispositivo (el índice pasa a tombstone y se propaga). */
export async function deleteArchive(id) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['archives', 'archiveBodies'], 'readwrite');
    const index = await req(tx.objectStore('archives').get(id));
    if (index && !isTombstone(index)) tx.objectStore('archives').put(tombstoneAt(index, at));
    tx.objectStore('archiveBodies').delete(id);
    await done(tx);
  });
}
