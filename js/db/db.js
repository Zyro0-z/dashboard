// IndexedDB: apertura y migraciones versionadas.
//   v1: esquema inicial.
//   v2: añade `updatedAt` a todos los registros (sincronización; los borrados pasan a ser tombstones).
//   v3: categorías definidas por el usuario. `milestones` → `events` (con `categoryId`), nuevos stores
//       `categories` y `activities`. Antes de tocar nada se guarda un snapshot JSON en `meta`
//       (`preMigrationBackup`); toda la migración ocurre en la MISMA transacción de actualización:
//       o se completa entera o no se aplica nada (los datos v2 siguen intactos).

import { nowMs } from '../lib/clock.js';
import { ensureUpdatedAt, V2_COLLECTIONS } from '../lib/merge.js';
import { buildPreMigrationBackup, countRecords, migrateStateV2ToV3 } from '../lib/migrate.js';

export const DB_NAME = 'dashboard';
export const DB_VERSION = 3;

export const DATA_STORES = ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog'];
export const ALL_STORES = [...DATA_STORES, 'meta'];
export const PRE_MIGRATION_KEY = 'preMigrationBackup';

/**
 * Migraciones por versión destino: (db, tx, next). Cada una llama a `next()` cuando termina,
 * de modo que se ejecutan SIEMPRE en orden aunque sean asíncronas (cursores, lecturas).
 */
const MIGRATIONS = {
  1(db, tx, next) {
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
    next();
  },

  /** v2: sella con `updatedAt` los registros existentes (instante de la migración). */
  2(db, tx, next) {
    const stamp = nowMs();
    const names = V2_COLLECTIONS.filter((name) => db.objectStoreNames.contains(name));
    let remaining = names.length;
    if (!remaining) return next();
    for (const name of names) {
      const cursorRequest = tx.objectStore(name).openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (cursor) {
          const stamped = ensureUpdatedAt(cursor.value, stamp);
          if (stamped !== cursor.value) cursor.update(stamped);
          cursor.continue();
        } else if (--remaining === 0) {
          next();
        }
      };
    }
  },

  /** v3: categorías, eventos y actividades (sin pérdida; ver cabecera). */
  3(db, tx, next) {
    const stamp = nowMs();
    const names = V2_COLLECTIONS.filter((name) => db.objectStoreNames.contains(name));
    const state = {};
    let remaining = names.length;

    const apply = () => {
      // 1) Snapshot del estado previo (solo si hay algo que proteger).
      const total = Object.values(countRecords(state)).reduce((sum, n) => sum + n, 0);
      if (total > 0) tx.objectStore('meta').put(buildPreMigrationBackup(state, { fromVersion: 2, createdAt: stamp }));

      // 2) Estado migrado (puro, testeado con datos v2 reales).
      const migrated = migrateStateV2ToV3(state);

      // 3) Esquema nuevo.
      const activities = db.createObjectStore('activities', { keyPath: 'id' });
      activities.createIndex('categoryId', 'categoryId');
      const events = db.createObjectStore('events', { keyPath: 'id' });
      events.createIndex('date', 'date');
      events.createIndex('subjectId', 'subjectId');
      events.createIndex('status', 'status');
      events.createIndex('categoryId', 'categoryId');
      const categories = db.createObjectStore('categories', { keyPath: 'id' });

      for (const record of migrated.activities) activities.put(record);
      for (const record of migrated.events) events.put(record);
      for (const record of migrated.categories) categories.put(record);
      if (db.objectStoreNames.contains('milestones')) db.deleteObjectStore('milestones');
      next();
    };

    if (!remaining) return apply();
    for (const name of names) {
      const request = tx.objectStore(name).getAll();
      request.onsuccess = () => {
        state[name] = request.result;
        if (--remaining === 0) apply();
      };
    }
  },
};

function runMigrations(db, tx, from, to) {
  const step = (version) => {
    if (version > to) return;
    MIGRATIONS[version](db, tx, () => step(version + 1));
  };
  step(from + 1);
}

let dbPromise = null;
const BLOCKED_MS = 8000;
const unavailableListeners = new Set();

/** Registra un aviso para cuando la base de datos no se puede (re)abrir. Devuelve la función para quitarlo. */
export function onDbUnavailable(fn) {
  unavailableListeners.add(fn);
  return () => unavailableListeners.delete(fn);
}

export function openDB() {
  if (dbPromise) return dbPromise;
  const promise = new Promise((resolve, reject) => {
    let blockedTimer = null;
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      runMigrations(db, request.transaction, event.oldVersion, event.newVersion);
    };
    request.onsuccess = () => {
      clearTimeout(blockedTimer);
      const db = request.result;
      // Una conexión cerrada (otra pestaña o versión, o el navegador la mata) no se reutiliza nunca:
      // la siguiente operación abre una nueva.
      const drop = () => {
        if (dbPromise === promise) dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        drop();
      };
      db.onclose = drop;
      resolve(db);
    };
    request.onerror = () => {
      clearTimeout(blockedTimer);
      reject(request.error);
    };
    // Bloqueada por otra pestaña: esa pestaña recibe `versionchange` y se cierra sola; si no lo hace, se abandona.
    request.onblocked = () => {
      blockedTimer = setTimeout(() => reject(new Error('La base de datos está bloqueada por otra pestaña.')), BLOCKED_MS);
    };
  });
  dbPromise = promise;
  promise.catch(() => {
    if (dbPromise === promise) dbPromise = null;
  });
  return promise;
}

const CONNECTION_ERRORS = new Set(['InvalidStateError', 'UnknownError']);

/**
 * Ejecuta `fn(db)` con la conexión vigente. Si falla por la conexión (cerrada, perdida), la reabre UNA vez y
 * reintenta; las operaciones de repo son idempotentes (put, tombstone). Otros errores (cuota, datos) se propagan.
 */
export async function withDB(fn) {
  try {
    return await fn(await openDB());
  } catch (error) {
    if (error?.name === 'VersionError') {
      // Otra pestaña ya subió la base de datos a una versión más nueva que este código: reintentar no sirve.
      for (const listener of unavailableListeners) listener(error);
      throw error;
    }
    if (!CONNECTION_ERRORS.has(error?.name)) throw error;
    dbPromise = null;
    try {
      return await fn(await openDB());
    } catch (retryError) {
      if (CONNECTION_ERRORS.has(retryError?.name) || retryError?.name === 'VersionError') {
        for (const listener of unavailableListeners) listener(retryError);
      }
      throw retryError;
    }
  }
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
