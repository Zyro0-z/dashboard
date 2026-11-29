// Migraciones de esquema (lógica pura, sin DOM ni IndexedDB). Todas devuelven datos nuevos y NO mutan la entrada.
//
//   v2 → v3: «hitos» con tipo fijo pasan a «eventos» con categoría; aparecen `categories` y `activities`.
//   v3 → v4: los eventos ganan `endDate` y `repeat` (null) y pueden no tener fecha; las excepciones ganan `eventId` y
//            `toDate` (null); aparecen `templates`, `examPeriods`, `attendance` y `archives` (vacíos).
//
// Regla de oro: no se pierde ni se altera ningún registro. Los ids se conservan (también los de tombstones)
// y los sellos `updatedAt`/`deletedAt` no cambian. Las categorías por defecto se crean con `updatedAt: 0` e ids
// fijos: cualquier edición real (o borrado) posterior las supera, y dos dispositivos que migran por separado
// generan exactamente los mismos registros.

import { LEGACY_TYPE_TO_CATEGORY } from './constants.js';
import { defaultCategories } from './categories.js';

const OTHER = 'cat-other';

/** Hito v2 → evento v3. Conserva todos los campos (incluidos `updatedAt` y `deletedAt`). */
export function milestoneToEvent(m) {
  const { type, ...rest } = m;
  return {
    ...rest,
    categoryId: LEGACY_TYPE_TO_CATEGORY[type] ?? OTHER,
    subjectId: rest.subjectId ?? null,
    endTime: null,
    place: '',
    notes: '',
  };
}

/** Categorías por defecto como registros sincronizables (sello 0, ver arriba). */
export function defaultCategoryRecords() {
  return defaultCategories().map((c) => ({ ...c, updatedAt: 0 }));
}

const list = (x) => (Array.isArray(x) ? x : []);

/**
 * Estado de IndexedDB v2 (stores con tombstones) → v3.
 * `categories` se rellena solo con las que faltan; si ya hubiera alguna se respeta.
 */
export function migrateStateV2ToV3(state) {
  const have = new Set(list(state.categories).map((c) => c.id));
  return {
    subjects: list(state.subjects).map((r) => ({ ...r })),
    blocks: list(state.blocks).map((r) => ({ ...r })),
    activities: list(state.activities).map((r) => ({ ...r })),
    exceptions: list(state.exceptions).map((r) => ({ ...r })),
    events: [...list(state.events).map((r) => ({ ...r })), ...list(state.milestones).map(milestoneToEvent)],
    categories: [...list(state.categories).map((r) => ({ ...r })), ...defaultCategoryRecords().filter((c) => !have.has(c.id))],
    gymRoutine: list(state.gymRoutine).map((r) => ({ ...r })),
    gymLog: list(state.gymLog).map((r) => ({ ...r })),
  };
}

/** Documento remoto data.json v2 → v3 (mismo mapeo, más cabecera y preferencias). */
export function migrateDocV2ToV3(doc) {
  const { milestones, ...rest } = doc;
  const migrated = migrateStateV2ToV3({ ...rest, milestones });
  return { ...rest, ...migrated, schemaVersion: 3 };
}

/** Backup legado (formato 1 o 2: sin sellos, con `milestones`) → formato 3. */
export function migrateBackupToV3(backup) {
  const { milestones, ...rest } = backup;
  const migrated = migrateStateV2ToV3({ ...rest, milestones });
  return { ...rest, ...migrated, schemaVersion: 3 };
}

/** Recuento por store (para el snapshot previo a una migración). */
export function countRecords(state) {
  return Object.fromEntries(Object.entries(state).map(([name, records]) => [name, list(records).length]));
}

/** Snapshot JSON del estado previo, tal como se guarda en `meta` bajo `preMigrationBackup`. */
export function buildPreMigrationBackup(state, { fromVersion, createdAt }) {
  return {
    key: 'preMigrationBackup',
    fromVersion,
    createdAt,
    counts: countRecords(state),
    json: JSON.stringify(state),
  };
}

// ---------- v3 → v4 ----------

/** Añade los campos nuevos con su valor neutro SIN tocar nada más (ni `updatedAt` ni `deletedAt`). */
const withDefaults = (record, defaults) => {
  const out = { ...record };
  for (const [key, value] of Object.entries(defaults)) if (!(key in out)) out[key] = value;
  return out;
};

export const eventToV4 = (e) => withDefaults(e, { endDate: null, repeat: null });
export const exceptionToV4 = (x) => withDefaults(x, { eventId: null, toDate: null });

/**
 * Estado de IndexedDB v3 → v4. No pierde ni altera ningún registro (tombstones incluidos): los registros existentes
 * conservan ids y sellos; solo reciben los campos nuevos en su valor neutro, igual en todos los dispositivos.
 */
export function migrateStateV3ToV4(state) {
  return {
    subjects: list(state.subjects).map((r) => ({ ...r })),
    blocks: list(state.blocks).map((r) => ({ ...r })),
    activities: list(state.activities).map((r) => ({ ...r })),
    exceptions: list(state.exceptions).map(exceptionToV4),
    events: list(state.events).map(eventToV4),
    categories: list(state.categories).map((r) => ({ ...r })),
    gymRoutine: list(state.gymRoutine).map((r) => ({ ...r })),
    gymLog: list(state.gymLog).map((r) => ({ ...r })),
    templates: list(state.templates).map((r) => ({ ...r })),
    examPeriods: list(state.examPeriods).map((r) => ({ ...r })),
    attendance: list(state.attendance).map((r) => ({ ...r })),
    archives: list(state.archives).map((r) => ({ ...r })),
  };
}

/** Documento remoto data.json v3 → v4 (mismo mapeo; conserva `prefs`). */
export function migrateDocV3ToV4(doc) {
  return { ...doc, ...migrateStateV3ToV4(doc), schemaVersion: 4 };
}

/** Documento remoto de cualquier versión anterior (2 o 3) → v4. */
export function migrateDocToV4(doc) {
  const v3 = doc.schemaVersion === 2 ? migrateDocV2ToV3(doc) : doc;
  return migrateDocV3ToV4(v3);
}

/** Backup de formato 1, 2 o 3 → 4. */
export function migrateBackupToV4(backup) {
  const v3 = backup.schemaVersion >= 3 ? backup : migrateBackupToV3(backup);
  return { ...v3, ...migrateStateV3ToV4(v3), schemaVersion: 4 };
}
