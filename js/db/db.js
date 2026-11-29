// IndexedDB: apertura y migraciones versionadas.

export const DB_NAME = 'dashboard';
export const DB_VERSION = 1;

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
