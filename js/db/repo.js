// Acceso a datos sobre IndexedDB. Todas las operaciones compuestas van en UNA transacción.
//
// Sincronización: cada escritura estampa `updatedAt` (nowMs) y borrar = tombstone (`deletedAt`), de modo
// que los borrados se propagan. Las lecturas normales (`loadAll`) devuelven solo registros vivos;
// `loadAllRaw` incluye los tombstones (lo usa la sincronización).

import { nowMs } from '../lib/clock.js';
import { KEY_FIELD, isTombstone, mergeRecord, nextStamp, purgeExpired, stableStringify, tombstone } from '../lib/merge.js';
import { defaultCategories } from '../lib/categories.js';
import { DATA_STORES, PRE_MIGRATION_KEY, done, req, withDB } from './db.js';

const live = (records) => records.filter((r) => !isTombstone(r));

/** Registro nuevo/actualizado: sello de ahora y sin marca de borrado. */
function stamped(value, at = nowMs()) {
  const { deletedAt, ...rest } = value;
  void deletedAt;
  return { ...rest, updatedAt: at };
}

const tombstoneAt = (record, at) => tombstone(record, nextStamp(record, at));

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
    const tx = db.transaction(['subjects', 'blocks', 'exceptions', 'events'], 'readwrite');
    const blocks = await req(tx.objectStore('blocks').index('subjectId').getAll(subjectId));
    for (const block of blocks) {
      killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(block.id)), at);
    }
    killAll(tx.objectStore('blocks'), blocks, at);
    killAll(tx.objectStore('events'), await req(tx.objectStore('events').index('subjectId').getAll(subjectId)), at);
    const subject = await req(tx.objectStore('subjects').get(subjectId));
    if (subject) killAll(tx.objectStore('subjects'), [subject], at);
    await done(tx);
  });
}

/** Borra una clase y sus excepciones. */
export async function removeBlockCascade(blockId) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(['blocks', 'exceptions'], 'readwrite');
    killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(blockId)), at);
    const block = await req(tx.objectStore('blocks').get(blockId));
    if (block) killAll(tx.objectStore('blocks'), [block], at);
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
    const tx = db.transaction(['categories', 'events', 'activities'], 'readwrite');
    if (reassignTo) {
      for (const name of ['events', 'activities']) {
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
const RESTORE_ORDER = ['categories', 'subjects', 'activities', 'blocks', 'events', 'exceptions'];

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
 * lo que ya existía y no viene en `data` pasa a tombstone (para que el cambio se propague).
 */
export async function replaceAll(data) {
  const at = nowMs();
  return withDB(async (db) => {
    const tx = db.transaction(DATA_STORES, 'readwrite');
    for (const name of DATA_STORES) {
      const os = tx.objectStore(name);
      const key = KEY_FIELD[name];
      const incoming = data[name] ?? [];
      const keep = new Set(incoming.map((r) => r[key]));
      const existing = await req(os.getAll());
      killAll(os, existing.filter((r) => !keep.has(r[key])), at);
      const previous = new Map(existing.map((r) => [r[key], r]));
      for (const record of incoming) os.put(stamped(record, nextStamp(previous.get(record[key]), at)));
    }
    await done(tx);
  });
}

/** Borra todo (tombstones, para que la nube también se vacíe) y vuelve a crear las categorías por defecto. */
export async function clearAll() {
  await replaceAll({ categories: defaultCategories() });
}

// ---------- Copia previa a la migración (meta) ----------

export async function readPreMigrationBackup() {
  return withDB(async (db) => {
    return (await req(db.transaction('meta', 'readonly').objectStore('meta').get(PRE_MIGRATION_KEY))) ?? null;
  });
}

export async function clearPreMigrationBackup() {
  return withDB(async (db) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete(PRE_MIGRATION_KEY);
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
