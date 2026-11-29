// Modelo de fusión para la sincronización (lógica pura, sin DOM ni red).
//
// Cada registro lleva `updatedAt` (epoch ms, entero). Un borrado es un tombstone: el mismo registro con
// `deletedAt` (y `updatedAt` = instante del borrado). Gana el `updatedAt` mayor; en empate exacto gana,
// de forma SIMÉTRICA, el tombstone y, si ambos son del mismo tipo, el de mayor `stableStringify` (así el
// resultado no depende de quién fusiona ni en qué orden). Los tombstones se purgan a los 90 días.
//
// Propiedades (verificadas en tests/merge.test.js):
//  - Idempotente: merge(merge(a, b), b) == merge(a, b) y merge(m, m) == m.
//  - Conmutativo: merge(a, b) == merge(b, a), también en empates.
//  - Asociativo con documentos referencialmente completos (cada hijo con su padre en el mismo documento).
//  - Determinista: los tombstones que crea `reconcile` llevan un sello derivado de los datos, no del reloj.
//  - No muta las entradas.

import { SYNC_APP_ID, SYNC_SCHEMA_VERSION, TOMBSTONE_RETENTION_DAYS } from './constants.js';
import { isValidDate } from './dates.js';
import { migrateDocToV4 } from './migrate.js';
import {
  firstNonObject, isValidUrl, validateActivity, validateArchive, validateAttendance, validateBlock, validateCategory, validateEvent,
  validateException, validateExamPeriod, validateGymDay, validateGymLog, validateSubject, validateTemplate,
} from './model.js';

export const COLLECTIONS = [
  'subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog',
  'templates', 'examPeriods', 'attendance', 'archives',
];
export const KEY_FIELD = {
  subjects: 'id',
  blocks: 'id',
  activities: 'id',
  exceptions: 'id',
  events: 'id',
  categories: 'id',
  gymRoutine: 'weekday',
  gymLog: 'date',
  templates: 'id',
  examPeriods: 'id',
  attendance: 'key',
  archives: 'id',
};
/** Colecciones del esquema v3 (documento remoto v3, backups v3 y la migración v3→v4). */
export const V3_COLLECTIONS = ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog'];
/** Colecciones del esquema v2 (el documento remoto v2 y la migración v1→v2). */
export const V2_COLLECTIONS = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
export const RETENTION_MS = TOMBSTONE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const VALIDATORS = {
  subjects: validateSubject,
  blocks: validateBlock,
  activities: validateActivity,
  exceptions: validateException,
  events: validateEvent,
  categories: validateCategory,
  gymRoutine: validateGymDay,
  gymLog: validateGymLog,
  templates: validateTemplate,
  examPeriods: validateExamPeriod,
  attendance: validateAttendance,
  archives: validateArchive,
};

/** Problemas de contenido de un registro (los tombstones no se validan). */
export const recordProblems = (name, record) => (isTombstone(record) ? [] : VALIDATORS[name](record));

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

/** ¿El registro vivo `current` cambió (otra pestaña, sincronización) desde que se leyó con sello `baseStamp`? */
export const changedSince = (baseStamp, current) => Boolean(current) && !isTombstone(current) && stampOf(current) !== (baseStamp ?? 0);

/** Empate exacto de updatedAt: gana el tombstone; si no, el de mayor representación estable. Simétrico. */
function tieBreak(a, b) {
  const aDead = isTombstone(a);
  if (aDead !== isTombstone(b)) return aDead ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

/** Gana el updatedAt mayor; en empate, `tieBreak` (simétrico: merge(a, b) == merge(b, a)). */
export function mergeRecord(local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const l = stampOf(local);
  const r = stampOf(remote);
  if (r !== l) return r > l ? remote : local;
  return tieBreak(local, remote);
}

/** Añade `updatedAt` a un registro que no lo tenga (migración IndexedDB v1 → v2). */
export function ensureUpdatedAt(record, stamp) {
  return Number.isFinite(record.updatedAt) ? record : { ...record, updatedAt: stamp };
}

/** Migración v1 → v2 de un conjunto de datos completo. */
export function migrateV1ToV2(data, stamp) {
  const out = { ...data };
  for (const name of V2_COLLECTIONS) out[name] = (data[name] ?? []).map((r) => ensureUpdatedAt(r, stamp));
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
    const live = d[name].filter((r) => !isTombstone(r));
    counts[name] = live.length;
    // Las categorías por defecto sin tocar (updatedAt 0) no son «datos del usuario»: un dispositivo recién
    // instalado no debe pedir confirmación de fusión por tenerlas.
    total += name === 'categories' ? live.filter((r) => stampOf(r) !== 0).length : live.length;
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
  if (r.updatedAt !== l.updatedAt) return { gymUrl: r.updatedAt > l.updatedAt ? r : l };
  return { gymUrl: r.value >= l.value ? r : l }; // empate: simétrico
}

/**
 * Si un padre se borró (o no existe), sus hijos vivos pasan a tombstone. DETERMINISTA: el instante es el del
 * borrado del padre o, si el padre no aparece, el propio `updatedAt` del hijo (nunca el reloj de quien fusiona).
 */
function reconcile(doc) {
  const index = (list) => new Map(list.map((r) => [r.id, r]));
  const liveIn = (map, id) => map.has(id) && !isTombstone(map.get(id));
  const orphanTime = (map, id, record) => (map.has(id) && isTombstone(map.get(id)) ? map.get(id).deletedAt : stampOf(record));
  // Devuelve el registro, o su tombstone si el padre (referenciado por `parentId`) ya no está vivo.
  const settle = (record, parents, parentId) =>
    isTombstone(record) || liveIn(parents, parentId) ? record : tombstone(record, orphanTime(parents, parentId, record));

  const subjects = index(doc.subjects);
  doc.blocks = doc.blocks.map((b) => settle(b, subjects, b.subjectId));
  // Un evento depende de su asignatura solo si tiene una (los eventos sin asignatura no tienen padre).
  doc.events = doc.events.map((m) => (m.subjectId ? settle(m, subjects, m.subjectId) : m));

  const blocks = index(doc.blocks);
  const activities = index(doc.activities);
  const events = index(doc.events);
  doc.exceptions = doc.exceptions.map((x) => {
    if (x.blockId) return settle(x, blocks, x.blockId);
    if (x.activityId) return settle(x, activities, x.activityId);
    if (x.eventId) return settle(x, events, x.eventId);
    return x;
  });
  // La asistencia depende de su clase.
  doc.attendance = doc.attendance.map((a) => settle(a, blocks, a.blockId));
}

/**
 * Fusiona dos documentos y devuelve uno nuevo, normalizado.
 * @param {object} local
 * @param {object} remote
 * @param {{now: number}} options  `now` en ms (para la purga de tombstones)
 */
export function mergeDocs(local, remote, { now }) {
  const l = withDefaults(local);
  const r = withDefaults(remote);
  const out = { app: SYNC_APP_ID, schemaVersion: SYNC_SCHEMA_VERSION };
  for (const name of COLLECTIONS) out[name] = mergeCollection(name, l[name], r[name]);
  reconcile(out);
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

/**
 * Valida un documento remoto.
 * Errores ESTRUCTURALES (no es el documento de la app, listas ausentes, elementos que no son objetos, claves
 * ausentes o duplicadas, URL del gimnasio) → no se puede usar nada: `ok:false`.
 * Con `{ quarantine: true }` los registros que solo fallan en su CONTENIDO (título demasiado largo, valores fuera de
 * rango, sellos no válidos…) se apartan a `quarantined` (se conservan en la nube, no se aplican) y el resto se usa.
 * @returns {{ok:boolean, errors:string[], doc:object|null, quarantined:object, quarantinedCount:number}}
 */
export function validateRemoteDoc(raw, { quarantine = false } = {}) {
  const errors = [];
  const fail = () => ({ ok: false, errors: errors.slice(0, MAX_ERRORS), doc: null, quarantined: {}, quarantinedCount: 0 });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('El contenido no es un objeto JSON.');
    return fail();
  }
  if (raw.app !== SYNC_APP_ID) errors.push('El archivo no pertenece a esta aplicación.');
  if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) errors.push('Falta schemaVersion.');
  else if (raw.schemaVersion > SYNC_SCHEMA_VERSION) {
    errors.push(`Creado con una versión más reciente (${raw.schemaVersion}) que la soportada (${SYNC_SCHEMA_VERSION}).`);
  } else if (raw.schemaVersion < SYNC_SCHEMA_VERSION) {
    errors.push(`Versión anterior sin migrar (${raw.schemaVersion}).`);
  }
  for (const name of COLLECTIONS) if (!Array.isArray(raw[name])) errors.push(`Falta la lista «${name}».`);
  if (errors.length) return fail();

  const quarantined = {};
  let quarantinedCount = 0;
  const clean = { ...raw };
  for (const name of COLLECTIONS) {
    const key = KEY_FIELD[name];
    const seen = new Set();
    const kept = [];
    raw[name].forEach((record, index) => {
      const label = `${name}[${index}]`;
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        errors.push(`${label}: no es un objeto.`);
        return;
      }
      const id = record[key];
      if (id === undefined || id === null || id === '') {
        errors.push(`${label}: falta «${key}».`);
        return;
      }
      if (seen.has(id)) {
        errors.push(`${label}: «${key}» duplicado.`);
        return;
      }
      seen.add(id);
      const problems = [];
      if (record.updatedAt !== undefined && !(Number.isInteger(record.updatedAt) && record.updatedAt >= 0)) problems.push('updatedAt no válido.');
      if (record.deletedAt !== undefined && !Number.isInteger(record.deletedAt)) problems.push('deletedAt no válido.');
      if (name === 'gymLog' && !isValidDate(record.date)) problems.push('fecha no válida.');
      if (!problems.length && !isTombstone(record)) problems.push(...VALIDATORS[name](record));
      if (!problems.length) {
        kept.push(record);
      } else if (quarantine) {
        (quarantined[name] ??= []).push(record);
        quarantinedCount += 1;
      } else {
        errors.push(`${label}: ${problems[0]}`);
      }
    });
    clean[name] = kept;
  }

  const gymUrl = raw.prefs?.gymUrl;
  if (gymUrl !== undefined) {
    const valid = gymUrl && typeof gymUrl.value === 'string' && (gymUrl.value === '' || isValidUrl(gymUrl.value));
    if (!valid) errors.push('prefs.gymUrl no es válido.');
  }
  if (errors.length) return fail();

  return { ok: true, errors: [], doc: normalizeDoc(clean), quarantined, quarantinedCount };
}

/** Une `doc` con los registros en cuarentena (solo los que no tienen ya un registro válido con su misma clave). */
function withQuarantine(doc, quarantined) {
  const out = { ...doc };
  let kept = 0;
  for (const name of COLLECTIONS) {
    const key = KEY_FIELD[name];
    const present = new Set(out[name].map((r) => r[key]));
    const extra = (quarantined[name] ?? []).filter((r) => !present.has(r[key]));
    kept += extra.length;
    out[name] = [...out[name], ...extra];
  }
  return { doc: normalizeDoc(out), kept };
}

/** El documento remoto tal como está en la nube: lo válido más lo que se apartó. */
export const rebuildRemoteDoc = (remoteDoc, quarantined = {}) => withQuarantine(remoteDoc, quarantined).doc;

/**
 * Documento a SUBIR: lo fusionado sin los registros locales que no pasan la validación (en su lugar, la versión
 * válida de la nube si existe) y CON los registros en cuarentena de la nube (no se pierden). Un registro válido
 * local sustituye a uno en cuarentena con su misma clave (reparación).
 * @returns {{doc:object, ignored:number}} ignored = registros inválidos sin sincronizar (locales + en cuarentena)
 */
export function buildUploadDoc(merged, remoteDoc, quarantined = {}) {
  const out = { ...merged };
  let rejected = 0;
  for (const name of COLLECTIONS) {
    const key = KEY_FIELD[name];
    const remoteByKey = new Map(remoteDoc[name].map((r) => [r[key], r]));
    const list = [];
    for (const record of merged[name]) {
      if (recordProblems(name, record).length === 0) {
        list.push(record);
        continue;
      }
      rejected += 1;
      const fallback = remoteByKey.get(record[key]);
      if (fallback) list.push(fallback);
    }
    out[name] = list;
  }
  const { doc, kept } = withQuarantine(out, quarantined);
  return { doc, ignored: rejected + kept };
}

/**
 * Lee un data.json remoto de cualquier versión soportada.
 *  - versión mayor que la del cliente → `tooNew` (NO se debe escribir nada: un cliente antiguo nunca pisa datos nuevos).
 *  - versión 2 o 3 → se migra en memoria a la 4 (`migrated: true`; el cliente la escribirá ya migrada en su primera subida).
 * @returns {{ok:boolean, tooNew:boolean, migrated:boolean, version:number|null, errors:string[], doc:object|null}}
 */
export function readRemoteDoc(raw) {
  try {
    return readRemoteDocUnsafe(raw);
  } catch {
    return { tooNew: false, migrated: false, version: null, doc: null, quarantined: {}, quarantinedCount: 0, ok: false, errors: ['El contenido tiene una estructura no válida.'] };
  }
}

function readRemoteDocUnsafe(raw) {
  const base = { tooNew: false, migrated: false, version: null, doc: null, quarantined: {}, quarantinedCount: 0 };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...base, ok: false, errors: ['El contenido no es un objeto JSON.'] };
  }
  if (raw.app !== SYNC_APP_ID) return { ...base, ok: false, errors: ['El archivo no pertenece a esta aplicación.'] };
  const version = Number.isInteger(raw.schemaVersion) ? raw.schemaVersion : null;
  if (version !== null && version > SYNC_SCHEMA_VERSION) {
    return { ...base, ok: false, tooNew: true, version, errors: [`Versión ${version} más reciente que la soportada (${SYNC_SCHEMA_VERSION}).`] };
  }
  if (version === 2 || version === 3) {
    // Versiones anteriores: se migran en memoria y el cliente las sube ya migradas en su primera escritura.
    const lists = version === 2 ? V2_COLLECTIONS : V3_COLLECTIONS;
    const missing = lists.find((name) => !Array.isArray(raw[name]));
    if (missing) return { ...base, ok: false, version, errors: [`Falta la lista «${missing}».`] };
    const shape = firstNonObject(raw, lists);
    if (shape) return { ...base, ok: false, version, errors: [shape] };
    return { ...validateRemoteDoc(migrateDocToV4(raw), { quarantine: true }), tooNew: false, migrated: true, version };
  }
  return { ...validateRemoteDoc(raw, { quarantine: true }), tooNew: false, migrated: false, version };
}
