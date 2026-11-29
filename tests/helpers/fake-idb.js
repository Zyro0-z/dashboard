// IndexedDB en memoria para tests en Node (sin dependencias). Cubre exactamente lo que usa la app:
// open + versionchange (upgradeneeded), transacciones con autocommit, get/getAll/put/delete/clear/openCursor,
// índices simples, `onversionchange`, `onclose`, aborto con deshacer y fallos inyectables.
//
// Uso:  const idb = installFakeIndexedDB();   idb.reset();   idb.forceClose();   idb.faults.put = () => new DOMException('x','QuotaExceededError')

const clone = (value) => structuredClone(value);
const isKey = (v) => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const dom = (message, name) => new DOMException(message, name);

class FakeRequest {
  constructor(source = null, transaction = null) {
    this.result = undefined;
    this.error = null;
    this.source = source;
    this.transaction = transaction;
    this.readyState = 'pending';
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeStore {
  constructor(name, keyPath) {
    this.name = name;
    this.keyPath = keyPath;
    this.records = new Map();
    this.indexes = new Map(); // nombre → keyPath
  }
}

class FakeObjectStore {
  constructor(store, tx) {
    this._store = store;
    this._tx = tx;
    this.name = store.name;
    this.keyPath = store.keyPath;
  }

  get indexNames() {
    return [...this._store.indexes.keys()];
  }

  _write(fn) {
    if (this._tx.mode === 'readonly') throw dom('La transacción es de solo lectura.', 'ReadOnlyError');
    return this._tx._enqueue(this, fn, true);
  }

  get(key) {
    return this._tx._enqueue(this, () => {
      const found = this._store.records.get(key);
      return found === undefined ? undefined : clone(found);
    });
  }

  getAll() {
    return this._tx._enqueue(this, () => [...this._store.records.values()].map(clone));
  }

  put(value) {
    return this._write(() => {
      const key = value?.[this._store.keyPath];
      if (!isKey(key)) throw dom('Clave no válida.', 'DataError');
      const fault = this._tx._db._idb.faults.put?.(this._store.name, value);
      if (fault) throw fault;
      this._tx._log(this._store, key);
      this._store.records.set(key, clone(value));
      return key;
    });
  }

  delete(key) {
    return this._write(() => {
      this._tx._log(this._store, key);
      this._store.records.delete(key);
      return undefined;
    });
  }

  clear() {
    return this._write(() => {
      for (const key of [...this._store.records.keys()]) this._tx._log(this._store, key);
      this._store.records.clear();
      return undefined;
    });
  }

  count() {
    return this._tx._enqueue(this, () => this._store.records.size);
  }

  openCursor() {
    const keys = [...this._store.records.keys()];
    let position = -1;
    const request = new FakeRequest(this, this._tx);
    const step = () => {
      position += 1;
      while (position < keys.length && !this._store.records.has(keys[position])) position += 1;
      if (position >= keys.length) return null;
      const key = keys[position];
      const cursor = {
        key,
        get value() {
          return clone(store.records.get(key));
        },
        update: (value) => this._write(() => {
          this._tx._log(this._store, key);
          this._store.records.set(key, clone(value));
          return key;
        }),
        continue: () => this._tx._enqueue(this, step, false, request),
      };
      const store = this._store;
      return cursor;
    };
    return this._tx._enqueue(this, step, false, request);
  }

  index(name) {
    const keyPath = this._store.indexes.get(name);
    if (keyPath === undefined) throw dom(`No existe el índice «${name}».`, 'NotFoundError');
    return {
      getAll: (key) => this._tx._enqueue(this, () => [...this._store.records.values()]
        .filter((r) => isKey(r[keyPath]) && r[keyPath] === key)
        .map(clone)),
    };
  }

  createIndex(name, keyPath) {
    if (this._tx.mode !== 'versionchange') throw dom('Solo en versionchange.', 'InvalidStateError');
    this._store.indexes.set(name, keyPath);
    return {};
  }
}

class FakeTransaction {
  constructor(db, names, mode) {
    this._db = db;
    this.mode = mode;
    this.db = db;
    this._names = names;
    this._pending = 0;
    this._finished = false;
    this._undo = [];
    this._queue = Promise.resolve();
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this._scheduleCheck();
  }

  objectStore(name) {
    if (!this._names.includes(name)) throw dom(`El store «${name}» no está en la transacción.`, 'NotFoundError');
    const store = this._db._data.stores.get(name);
    if (!store) throw dom(`No existe el store «${name}».`, 'NotFoundError');
    return new FakeObjectStore(store, this);
  }

  _log(store, key) {
    this._undo.push({ store, key, had: store.records.has(key), value: store.records.has(key) ? clone(store.records.get(key)) : undefined });
  }

  _enqueue(os, fn, isWrite = false, existing = null) {
    if (this._finished) throw dom('La transacción ya ha terminado.', 'TransactionInactiveError');
    const request = existing ?? new FakeRequest(os, this);
    request.readyState = 'pending';
    this._pending += 1;
    setImmediate(() => {
      if (this._finished) return;
      let failed = null;
      try {
        request.result = fn();
      } catch (error) {
        failed = error;
      }
      this._pending -= 1;
      request.readyState = 'done';
      if (failed) {
        request.error = failed;
        request.onerror?.({ target: request });
        this.abort(failed);
        return;
      }
      request.onsuccess?.({ target: request });
      this._scheduleCheck();
    });
    return request;
  }

  _scheduleCheck() {
    setImmediate(() => setImmediate(() => {
      if (this._finished || this._pending > 0) return;
      this._finished = true;
      this._db._txDone(this);
      this.oncomplete?.({ target: this });
    }));
  }

  abort(error = null) {
    if (this._finished) return;
    this._finished = true;
    this.error = error;
    for (const entry of this._undo.reverse()) {
      if (entry.had) entry.store.records.set(entry.key, entry.value);
      else entry.store.records.delete(entry.key);
    }
    this._db._txDone(this);
    this.onerror?.({ target: this });
    this.onabort?.({ target: this });
  }
}

class FakeDatabase {
  constructor(idb, data, name) {
    this._idb = idb;
    this._data = data;
    this.name = name;
    this.closed = false;
    this.onversionchange = null;
    this.onclose = null;
    this.onabort = null;
    this._active = new Set();
  }

  get version() {
    return this._data.version;
  }

  get objectStoreNames() {
    const names = [...this._data.stores.keys()];
    return { contains: (n) => names.includes(n), get length() { return names.length; }, [Symbol.iterator]: () => names[Symbol.iterator]() };
  }

  createObjectStore(name, { keyPath } = {}) {
    if (!this._upgrading) throw dom('Solo en versionchange.', 'InvalidStateError');
    const store = new FakeStore(name, keyPath);
    this._data.stores.set(name, store);
    return new FakeObjectStore(store, this._upgrading);
  }

  deleteObjectStore(name) {
    if (!this._upgrading) throw dom('Solo en versionchange.', 'InvalidStateError');
    this._data.stores.delete(name);
  }

  transaction(names, mode = 'readonly') {
    if (this.closed) throw dom('The database connection is closing.', 'InvalidStateError');
    const list = Array.isArray(names) ? names : [names];
    for (const name of list) if (!this._data.stores.has(name)) throw dom(`No existe el store «${name}».`, 'NotFoundError');
    const tx = new FakeTransaction(this, list, mode);
    this._active.add(tx);
    return tx;
  }

  _txDone(tx) {
    this._active.delete(tx);
  }

  close() {
    this.closed = true;
  }
}

export class FakeIndexedDB {
  constructor() {
    this.dbs = new Map(); // nombre → { version, stores }
    this.connections = new Set();
    this.faults = { put: null, open: null };
    this.opens = 0;
  }

  /** Borra todo y cierra las conexiones (sin avisar). */
  reset() {
    for (const c of this.connections) c.closed = true;
    this.connections.clear();
    this.dbs.clear();
    this.faults = { put: null, open: null };
    this.opens = 0;
  }

  /** Simula que el navegador mata las conexiones (iOS al suspender): onclose y conexión inservible. */
  forceClose() {
    for (const c of [...this.connections]) {
      c.closed = true;
      this.connections.delete(c);
      c.onclose?.({ target: c });
    }
  }

  open(name, version = 1) {
    this.opens += 1;
    const request = new FakeRequest();
    request.onupgradeneeded = null;
    request.onblocked = null;
    setImmediate(() => this._open(request, name, version));
    return request;
  }

  _fail(request, error) {
    request.error = error;
    request.readyState = 'done';
    request.onerror?.({ target: request });
  }

  _open(request, name, version) {
    const fault = this.faults.open?.(name, version);
    if (fault) return this._fail(request, fault);
    let data = this.dbs.get(name);
    const oldVersion = data?.version ?? 0;
    if (oldVersion > version) return this._fail(request, dom('La versión pedida es menor que la existente.', 'VersionError'));

    const proceed = () => {
      if (!data) {
        data = { version: 0, stores: new Map() };
        this.dbs.set(name, data);
      }
      const db = new FakeDatabase(this, data, name);
      this.connections.add(db);
      const finish = () => {
        request.result = db;
        request.readyState = 'done';
        request.onsuccess?.({ target: request });
      };
      if (version > oldVersion) {
        const snapshot = new Map([...data.stores].map(([k, s]) => [k, { s, records: new Map(s.records), indexes: new Map(s.indexes) }]));
        const tx = new FakeTransaction(db, [...data.stores.keys()], 'versionchange');
        tx._names = new Proxy([], { get: (t, k) => (k === 'includes' ? () => true : t[k]) });
        db._upgrading = tx;
        request.result = db;
        request.transaction = tx;
        data.version = version;
        try {
          request.onupgradeneeded?.({ target: request, oldVersion, newVersion: version });
        } catch (error) {
          tx.abort(error);
        }
        tx.oncomplete = () => {
          db._upgrading = null;
          finish();
        };
        tx.onabort = () => {
          // Se deshace TODO el esquema y los datos (misma garantía que IndexedDB real).
          for (const [key, saved] of snapshot) {
            saved.s.records = saved.records;
            saved.s.indexes = saved.indexes;
            data.stores.set(key, saved.s);
          }
          for (const key of [...data.stores.keys()]) if (!snapshot.has(key)) data.stores.delete(key);
          data.version = oldVersion;
          db.closed = true;
          this.connections.delete(db);
          this._fail(request, tx.error ?? dom('Actualización abortada.', 'AbortError'));
        };
      } else {
        finish();
      }
    };

    if (version > oldVersion) {
      const others = [...this.connections].filter((c) => c.name === name && !c.closed);
      for (const c of others) c.onversionchange?.({ oldVersion, newVersion: version });
      if (others.some((c) => !c.closed)) {
        request.onblocked?.({ target: request });
        const wait = setInterval(() => {
          if ([...this.connections].some((c) => c.name === name && !c.closed)) return;
          clearInterval(wait);
          proceed();
        }, 1);
        return;
      }
    }
    proceed();
  }

  /** Estado crudo de un store (para aserciones). */
  dump(name, store) {
    const s = this.dbs.get(name)?.stores.get(store);
    return s ? [...s.records.values()].map(clone) : [];
  }
}

/** Instala un IndexedDB falso (y un localStorage mínimo) en globalThis. */
export function installFakeIndexedDB() {
  const idb = new FakeIndexedDB();
  globalThis.indexedDB = idb;
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => void data.set(k, String(v)),
      removeItem: (k) => void data.delete(k),
      clear: () => data.clear(),
    },
  });
  return idb;
}
