// Construye una base de datos IndexedDB en esquema v3 EXACTO (stores e índices que creaban las migraciones 1–3) y la
// rellena con un estado v3 (p. ej. tests/fixtures/v3-state.json). Sirve para probar la apertura en v4 sobre datos reales.
export async function buildV3Database(state, { meta = [] } = {}) {
  await new Promise((resolve, reject) => {
    const request = indexedDB.open('dashboard', 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('subjects', { keyPath: 'id' }).createIndex('term', 'term');
      const blocks = db.createObjectStore('blocks', { keyPath: 'id' });
      blocks.createIndex('subjectId', 'subjectId');
      blocks.createIndex('weekday', 'weekday');
      const exceptions = db.createObjectStore('exceptions', { keyPath: 'id' });
      exceptions.createIndex('date', 'date');
      exceptions.createIndex('blockId', 'blockId');
      db.createObjectStore('gymRoutine', { keyPath: 'weekday' });
      db.createObjectStore('gymLog', { keyPath: 'date' });
      db.createObjectStore('meta', { keyPath: 'key' });
      db.createObjectStore('activities', { keyPath: 'id' }).createIndex('categoryId', 'categoryId');
      const events = db.createObjectStore('events', { keyPath: 'id' });
      for (const index of ['date', 'subjectId', 'status', 'categoryId']) events.createIndex(index, index);
      db.createObjectStore('categories', { keyPath: 'id' });
      for (const name of Object.keys(state)) for (const record of state[name]) request.transaction.objectStore(name).put(structuredClone(record));
      for (const entry of meta) request.transaction.objectStore('meta').put(entry);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}
