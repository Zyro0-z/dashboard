// Modelo de fusión para la sincronización (lógica pura, sin DOM ni red).
//
// Cada registro lleva `updatedAt` (epoch ms, entero). Un borrado es un tombstone: el mismo registro con
// `deletedAt` (y `updatedAt` = instante del borrado). Gana el `updatedAt` mayor; en empate gana el REMOTO.
// Los tombstones se purgan a los 90 días.
//
// Propiedades (verificadas en tests/merge.test.js):
//  - Idempotente: merge(merge(a, b), b) == merge(a, b) y merge(m, m) == m.
//  - Conmutativo: merge(a, b) == merge(b, a). Única excepción inherente a «gana el remoto»:
//    dos registros con EXACTAMENTE el mismo updatedAt pero contenido distinto.
//  - No muta las entradas.

import { SYNC_APP_ID, SYNC_SCHEMA_VERSION, TOMBSTONE_RETENTION_DAYS } from './constants.js';
import { isValidDate } from './dates.js';
import {
  isValidUrl, validateBlock, validateException, validateGymDay, validateGymLog, validateMilestone, validateSubject,
} from './model.js';

export const COLLECTIONS = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
export const KEY_FIELD = {
  subjects: 'id',
  blocks: 'id',
  exceptions: 'id',
  milestones: 'id',
  gymRoutine: 'weekday',
  gymLog: 'date',
};
export const RETENTION_MS = TOMBSTONE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const VALIDATORS = {
  subjects: validateSubject,
  blocks: validateBlock,
  exceptions: validateException,
  milestones: validateMilestone,
  gymRoutine: validateGymDay,
  gymLog: validateGymLog,
};

// ---------- Registros ----------

export const stampOf = (record) => (Number.isFinite(record?.updatedAt) ? record.updatedAt : 0);
export const isTombstone = (record) => typeof record?.deletedAt === 'number';

/** Copia del registro marcada como borrada en el instante `at`. */
export function tombstone(record, at) {
  return { ...record, deletedAt: at, updatedAt: Math.max(stampOf(record), at) };
}

/**
 * Sello de una escritura local: el instante actual, pero SIEMPRE mayor que el del registro al que sustituye.
 * Así una edición o un borrado local gana al estado previo aunque el reloj vaya retrasado respecto al
 * dispositivo que lo escribió, esté congelado (?now=) o dos escrituras caigan en el mismo milisegundo.
 */
export const nextStamp = (existing, at) => Math.max(at, stampOf(existing) + 1);

/** Gana el updatedAt mayor; en empate, el remoto. */
export function mergeRecord(local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  return stampOf(remote) >= stampOf(local) ? remote : local;
}

/** Añade `updatedAt` a un registro que no lo tenga (migración IndexedDB v1 → v2). */
export function ensureUpdatedAt(record, stamp) {
  return Number.isFinite(record.updatedAt) ? record : { ...record, updatedAt: stamp };
}

/** Migración v1 → v2 de un conjunto de datos completo. */
export function migrateV1ToV2(data, stamp) {
  const out = { ...data };
  for (const name of COLLECTIONS) out[name] = (data[name] ?? []).map((r) => ensureUpdatedAt(r, stamp));
  return out;
}

/** Quita los campos de sincronización (para backups y exportaciones). */
export function stripSyncFields(record) {
  const { updatedAt, deletedAt, ...rest } = record;
  void updatedAt;
  void deletedAt;
  return rest;
}

// ---------- Utilidades de documento ----------

export function emptyDoc() {
  const doc = { app: SYNC_APP_ID, schemaVersion: SYNC_SCHEMA_VERSION, prefs: { gymUrl: { value: '', updatedAt: 0 } } };
  for (const name of COLLECTIONS) doc[name] = [];
  return doc;
}

function withDefaults(doc) {
  const base = emptyDoc();
  if (!doc) return base;
  for (const name of COLLECTIONS) base[name] = Array.isArray(doc[name]) ? doc[name] : [];
  const gymUrl = doc.prefs?.gymUrl;
  if (gymUrl && typeof gymUrl.value === 'string') base.prefs.gymUrl = { value: gymUrl.value, updatedAt: stampOf(gymUrl) };
  return base;
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((k) => value[k] !== undefined)
        .map((k) => [k, sortKeysDeep(value[k])]),
    );
  }
  return value;
}

const keyCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Documento con colecciones ordenadas por clave y claves de objeto ordenadas (salida estable). */
export function normalizeDoc(doc) {
  const d = withDefaults(doc);
  const out = { app: SYNC_APP_ID, schemaVersion: SYNC_SCHEMA_VERSION };
  for (const name of COLLECTIONS) {
    const key = KEY_FIELD[name];
    out[name] = [...d[name]].sort((a, b) => keyCompare(a[key], b[key])).map(sortKeysDeep);
  }
  out.prefs = sortKeysDeep(d.prefs);
  return out;
}

export function stableStringify(value) {
  return JSON.stringify(sortKeysDeep(value));
}

export function serializeDoc(doc) {
  return `${JSON.stringify(normalizeDoc(doc), null, 2)}\n`;
}

export function docEquals(a, b) {
  return stableStringify(normalizeDoc(a)) === stableStringify(normalizeDoc(b));
}

/** Recuento de registros vivos (sin tombstones) por colección. */
export function countLive(doc) {
  const d = withDefaults(doc);
  const counts = {};
  let total = 0;
  for (const name of COLLECTIONS) {
    counts[name] = d[name].filter((r) => !isTombstone(r)).length;
    total += counts[name];
  }
  counts.total = total;
  return counts;
}

// ---------- Fusión ----------

export function mergeCollection(name, localList, remoteList) {
  const key = KEY_FIELD[name];
  const map = new Map();
  for (const record of localList) map.set(record[key], record);
  for (const record of remoteList) map.set(record[key], mergeRecord(map.get(record[key]), record));
  return [...map.values()];
}

export function mergePrefs(local, remote) {
  const l = withDefaults({ prefs: local }).prefs.gymUrl;
  const r = withDefaults({ prefs: remote }).prefs.gymUrl;
  return { gymUrl: r.updatedAt >= l.updatedAt ? r : l };
}

/**
 * Si un padre se borró (o no existe), sus hijos vivos pasan a tombstone. Determinista:
 * el instante es el del borrado del padre (o `now` si el padre no aparece).
 */
function reconcile(doc, now) {
  const index = (list) => new Map(list.map((r) => [r.id, r]));
  const liveIn = (map, id) => map.has(id) && !isTombstone(map.get(id));
  const orphanTime = (map, id) => (map.has(id) && isTombstone(map.get(id)) ? map.get(id).deletedAt : now);
  // Devuelve el registro, o su tombstone si el padre (referenciado por `parentId`) ya no está vivo.
  const settle = (record, parents, parentId) =>
    isTombstone(record) || liveIn(parents, parentId) ? record : tombstone(record, orphanTime(parents, parentId));

  const subjects = index(doc.subjects);
  doc.blocks = doc.blocks.map((b) => settle(b, subjects, b.subjectId));
  doc.milestones = doc.milestones.map((m) => settle(m, subjects, m.subjectId));

  const blocks = index(doc.blocks);
  doc.exceptions = doc.exceptions.map((x) => (x.blockId ? settle(x, blocks, x.blockId) : x));
}

/**
 * Fusiona dos documentos y devuelve uno nuevo, normalizado.
 * @param {object} local
 * @param {object} remote
 * @param {{now: number}} options  `now` en ms (para purga y huérfanos)
 */
export function mergeDocs(local, remote, { now }) {
  const l = withDefaults(local);
  const r = withDefaults(remote);
  const out = { app: SYNC_APP_ID, schemaVersion: SYNC_SCHEMA_VERSION };
  for (const name of COLLECTIONS) out[name] = mergeCollection(name, l[name], r[name]);
  reconcile(out, now);
  for (const name of COLLECTIONS) {
    out[name] = out[name].filter((rec) => !(isTombstone(rec) && now - rec.deletedAt > RETENTION_MS));
  }
  out.prefs = mergePrefs(l.prefs, r.prefs);
  return normalizeDoc(out);
}

/** Purga tombstones caducados de una lista de registros. */
export function purgeExpired(records, now) {
  return records.filter((rec) => !(isTombstone(rec) && now - rec.deletedAt > RETENTION_MS));
}

// ---------- Validación del documento remoto ----------

const MAX_ERRORS = 8;

/** @returns {{ok:boolean, errors:string[], doc:object|null}} */
export function validateRemoteDoc(raw) {
  const errors = [];
  const fail = () => ({ ok: false, errors: errors.slice(0, MAX_ERRORS), doc: null });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('El contenido no es un objeto JSON.');
    return fail();
  }
  if (raw.app !== SYNC_APP_ID) errors.push('El archivo no pertenece a esta aplicación.');
  if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) errors.push('Falta schemaVersion.');
  else if (raw.schemaVersion > SYNC_SCHEMA_VERSION) {
    errors.push(`Creado con una versión más reciente (${raw.schemaVersion}) que la soportada (${SYNC_SCHEMA_VERSION}).`);
  }
  for (const name of COLLECTIONS) if (!Array.isArray(raw[name])) errors.push(`Falta la lista «${name}».`);
  if (errors.length) return fail();

  for (const name of COLLECTIONS) {
    const key = KEY_FIELD[name];
    const seen = new Set();
    raw[name].forEach((record, index) => {
      const label = `${name}[${index}]`;
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        errors.push(`${label}: no es un objeto.`);
        return;
      }
      const id = record[key];
      if (id === undefined || id === null || id === '') errors.push(`${label}: falta «${key}».`);
      else if (seen.has(id)) errors.push(`${label}: «${key}» duplicado.`);
      seen.add(id);
      if (record.updatedAt !== undefined && !(Number.isInteger(record.updatedAt) && record.updatedAt >= 0)) {
        errors.push(`${label}: updatedAt no válido.`);
      }
      if (record.deletedAt !== undefined && !Number.isInteger(record.deletedAt)) errors.push(`${label}: deletedAt no válido.`);
      if (name === 'gymLog' && !isValidDate(record.date)) errors.push(`${label}: fecha no válida.`);
      if (!isTombstone(record)) {
        const problems = VALIDATORS[name](record);
        if (problems.length) errors.push(`${label}: ${problems[0]}`);
      }
    });
  }

  const gymUrl = raw.prefs?.gymUrl;
  if (gymUrl !== undefined) {
    const valid = gymUrl && typeof gymUrl.value === 'string' && (gymUrl.value === '' || isValidUrl(gymUrl.value));
    if (!valid) errors.push('prefs.gymUrl no es válido.');
  }
  if (errors.length) return fail();

  return { ok: true, errors: [], doc: normalizeDoc(raw) };
}
