// Acceso a datos sobre IndexedDB. Todas las operaciones compuestas van en UNA transacción.
//
// Sincronización: cada escritura estampa `updatedAt` (nowMs) y borrar = tombstone (`deletedAt`), de modo
// que los borrados se propagan. Las lecturas normales (`loadAll`) devuelven solo registros vivos;
// `loadAllRaw` incluye los tombstones (lo usa la sincronización).

import { nowMs } from '../lib/clock.js';
import { KEY_FIELD, isTombstone, mergeRecord, nextStamp, purgeExpired, stableStringify, tombstone } from '../lib/merge.js';
import { DATA_STORES, done, openDB, req } from './db.js';

const live = (records) => records.filter((r) => !isTombstone(r));

/** Registro nuevo/actualizado: sello de ahora y sin marca de borrado. */
function stamped(value, at = nowMs()) {
  const { deletedAt, ...rest } = value;
  void deletedAt;
  return { ...rest, updatedAt: at };
}

const tombstoneAt = (record, at) => tombstone(record, nextStamp(record, at));

async function readAll(storeNames) {
  const db = await openDB();
  const tx = db.transaction(storeNames, 'readonly');
  const entries = await Promise.all(storeNames.map(async (name) => [name, await req(tx.objectStore(name).getAll())]));
  return Object.fromEntries(entries);
}

/** Todos los registros, tombstones incluidos. */
export const loadAllRaw = () => readAll(DATA_STORES);

/** Solo registros vivos. */
export async function loadAll() {
  const raw = await loadAllRaw();
  return Object.fromEntries(Object.entries(raw).map(([name, records]) => [name, live(records)]));
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  const existing = await req(os.get(value[KEY_FIELD[store]]));
  const record = stamped(value, nextStamp(existing, nowMs()));
  os.put(record);
  await done(tx);
  return record;
}

export async function putMany(store, values) {
  const at = nowMs();
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const v of values) {
    const existing = await req(os.get(v[KEY_FIELD[store]]));
    os.put(stamped(v, nextStamp(existing, at)));
  }
  await done(tx);
}

/** Borra (tombstone) un registro por clave. */
export async function remove(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  const existing = await req(os.get(key));
  if (existing && !isTombstone(existing)) os.put(tombstoneAt(existing, nowMs()));
  await done(tx);
}

/** Tombstone de todos los vivos de un conjunto de registros (dentro de una transacción abierta). */
function killAll(os, records, at) {
  for (const record of records) if (!isTombstone(record)) os.put(tombstoneAt(record, at));
}

/** Borra una asignatura y TODO lo que depende de ella (bloques, excepciones de esos bloques, hitos). */
export async function removeSubjectCascade(subjectId) {
  const at = nowMs();
  const db = await openDB();
  const tx = db.transaction(['subjects', 'blocks', 'exceptions', 'milestones'], 'readwrite');
  const blocks = await req(tx.objectStore('blocks').index('subjectId').getAll(subjectId));
  for (const block of blocks) {
    killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(block.id)), at);
  }
  killAll(tx.objectStore('blocks'), blocks, at);
  killAll(tx.objectStore('milestones'), await req(tx.objectStore('milestones').index('subjectId').getAll(subjectId)), at);
  const subject = await req(tx.objectStore('subjects').get(subjectId));
  if (subject) killAll(tx.objectStore('subjects'), [subject], at);
  await done(tx);
}

/** Borra un bloque y sus excepciones. */
export async function removeBlockCascade(blockId) {
  const at = nowMs();
  const db = await openDB();
  const tx = db.transaction(['blocks', 'exceptions'], 'readwrite');
  killAll(tx.objectStore('exceptions'), await req(tx.objectStore('exceptions').index('blockId').getAll(blockId)), at);
  const block = await req(tx.objectStore('blocks').get(blockId));
  if (block) killAll(tx.objectStore('blocks'), [block], at);
  await done(tx);
}

/**
 * Sustituye TODO el contenido por `data` en una sola transacción: lo importado recibe updatedAt = ahora;
 * lo que ya existía y no viene en `data` pasa a tombstone (para que el cambio se propague).
 */
export async function replaceAll(data) {
  const at = nowMs();
  const db = await openDB();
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
}

/** Borra todo (tombstones, para que la nube también se vacíe). */
export async function clearAll() {
  await replaceAll({});
}

/**
 * Aplica un documento fusionado: por registro se conserva el de mayor updatedAt (en empate, el entrante),
 * de modo que una edición local hecha durante la sincronización nunca se pierde.
 * @returns {Promise<boolean>} true si cambió algo
 */
export async function applyDoc(doc) {
  const db = await openDB();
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
}

/** Elimina físicamente los tombstones con más de 90 días. */
export async function purgeExpiredTombstones(now = nowMs()) {
  const db = await openDB();
  const tx = db.transaction(DATA_STORES, 'readwrite');
  for (const name of DATA_STORES) {
    const os = tx.objectStore(name);
    const key = KEY_FIELD[name];
    const records = await req(os.getAll());
    const keep = new Set(purgeExpired(records, now).map((r) => r[key]));
    for (const record of records) if (!keep.has(record[key])) os.delete(record[key]);
  }
  await done(tx);
}
