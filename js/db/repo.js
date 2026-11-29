// Acceso a datos sobre IndexedDB. Todas las operaciones compuestas van en UNA transacción.

import { DATA_STORES, done, openDB, req } from './db.js';

export async function loadAll() {
  const db = await openDB();
  const tx = db.transaction(DATA_STORES, 'readonly');
  const entries = await Promise.all(DATA_STORES.map(async (name) => [name, await req(tx.objectStore(name).getAll())]));
  return Object.fromEntries(entries);
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await done(tx);
  return value;
}

export async function putMany(store, values) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  for (const v of values) tx.objectStore(store).put(v);
  await done(tx);
}

export async function remove(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}

/** Borra una asignatura y TODO lo que depende de ella (bloques, excepciones de esos bloques, hitos). */
export async function removeSubjectCascade(subjectId) {
  const db = await openDB();
  const tx = db.transaction(['subjects', 'blocks', 'exceptions', 'milestones'], 'readwrite');
  const blockKeys = await req(tx.objectStore('blocks').index('subjectId').getAllKeys(subjectId));
  for (const blockId of blockKeys) await deleteByIndex(tx.objectStore('exceptions'), 'blockId', blockId);
  await deleteByIndex(tx.objectStore('blocks'), 'subjectId', subjectId);
  await deleteByIndex(tx.objectStore('milestones'), 'subjectId', subjectId);
  tx.objectStore('subjects').delete(subjectId);
  await done(tx);
}

/** Borra un bloque y sus excepciones. */
export async function removeBlockCascade(blockId) {
  const db = await openDB();
  const tx = db.transaction(['blocks', 'exceptions'], 'readwrite');
  await deleteByIndex(tx.objectStore('exceptions'), 'blockId', blockId);
  tx.objectStore('blocks').delete(blockId);
  await done(tx);
}

async function deleteByIndex(store, indexName, key) {
  const keys = await req(store.index(indexName).getAllKeys(key));
  for (const primary of keys) store.delete(primary);
}

/** Sustituye TODO el contenido por `data` (una sola transacción: o entra todo o nada). */
export async function replaceAll(data) {
  const db = await openDB();
  const tx = db.transaction(DATA_STORES, 'readwrite');
  for (const name of DATA_STORES) {
    const store = tx.objectStore(name);
    store.clear();
    for (const value of data[name] ?? []) store.put(value);
  }
  await done(tx);
}

export async function clearAll() {
  await replaceAll({});
}
