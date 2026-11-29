// IndexedDB: apertura y migraciones versionadas.
//   v1: esquema inicial.
//   v2: añade `updatedAt` a todos los registros (sincronización; los borrados pasan a ser tombstones).

import { nowMs } from '../lib/clock.js';
import { ensureUpdatedAt } from '../lib/merge.js';

export const DB_NAME = 'dashboard';
export const DB_VERSION = 2;

export const DATA_STORES = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
export const ALL_STORES = [...DATA_STORES, 'meta'];

/** Migraciones por versión destino. onupgradeneeded ejecuta las que falten, en orden. */
const MIGRATIONS = {
  1(db) {
    const subjects = db.createObjectStore('subjects', { keyPath: 'id' });
    subjects.createIndex('term', 'term');

    const blocks = db.createObjectStore('blocks', { keyPath: 'id' });
    blocks.createIndex('subjectId', 'subjectId');
    blocks.createIndex('weekday', 'weekday');

    const exceptions = db.createObjectStore('exceptions', { keyPath: 'id' });
    exceptions.createIndex('date', 'date');
    exceptions.createIndex('blockId', 'blockId');

    const milestones = db.createObjectStore('milestones', { keyPath: 'id' });
    milestones.createIndex('date', 'date');
    milestones.createIndex('subjectId', 'subjectId');
    milestones.createIndex('status', 'status');

    db.createObjectStore('gymRoutine', { keyPath: 'weekday' });
    db.createObjectStore('gymLog', { keyPath: 'date' });
    db.createObjectStore('meta', { keyPath: 'key' });
  },

  /** v2: sella con `updatedAt` los registros existentes (instante de la migración). */
  2(db, tx) {
    const stamp = nowMs();
    for (const name of DATA_STORES) {
      if (!db.objectStoreNames.contains(name)) continue;
      const cursorRequest = tx.objectStore(name).openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const stamped = ensureUpdatedAt(cursor.value, stamp);
        if (stamped !== cursor.value) cursor.update(stamped);
        cursor.continue();
      };
    }
  },
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      for (let v = event.oldVersion + 1; v <= event.newVersion; v++) MIGRATIONS[v](db, request.transaction);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('La base de datos está bloqueada por otra pestaña.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

/** Promisifica un IDBRequest. */
export const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** Promesa que se resuelve al completarse la transacción. */
export const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transacción abortada.'));
  });
