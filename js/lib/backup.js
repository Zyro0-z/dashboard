// Backup JSON: construcción, validación y migración (lógica pura).
//
// Formato 3 (actual): subjects, blocks, activities, exceptions, events, categories, gymRoutine, gymLog, prefs.
// Formatos 1 y 2 (legado, hitos con tipo fijo): se migran al importar, sin perder nada.

import { APP_ID, DEFAULT_PREFS, LEGACY_BACKUP_VERSIONS, SCHEMA_VERSION } from './constants.js';
import { stripSyncFields } from './merge.js';
import { migrateBackupToV3 } from './migrate.js';
import {
  firstNonObject, normalizeActivity, normalizeBlock, normalizeCategory, normalizeEvent, normalizeException,
  normalizeSubject, validateActivity, validateBlock, validateCategory, validateEvent, validateException, validateGymDay, validateGymLog,
  validatePrefs, validateSubject,
} from './model.js';

const COLLECTIONS = ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog'];
const LEGACY_COLLECTIONS = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
const MAX_ERRORS = 12;

const PREF_KEYS = ['theme', 'activeTerm', 'gymUrl', 'targets'];

/**
 * El backup NO lleva campos de sincronización (updatedAt/deletedAt) y solo las preferencias conocidas:
 * así las credenciales y los metadatos de sincronización no pueden colarse nunca.
 */
export function buildBackup(data, exportedAt) {
  const clean = (list) => list.map(stripSyncFields);
  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    subjects: clean(data.subjects),
    blocks: clean(data.blocks),
    activities: clean(data.activities),
    exceptions: clean(data.exceptions),
    events: clean(data.events),
    categories: clean(data.categories),
    gymRoutine: clean(data.gymRoutine),
    gymLog: clean(data.gymLog),
    prefs: Object.fromEntries(PREF_KEYS.filter((k) => k in (data.prefs ?? {})).map((k) => [k, data.prefs[k]])),
  };
}

/** Migra copias de formatos anteriores al actual. */
export function migrateBackup(obj) {
  return LEGACY_BACKUP_VERSIONS.includes(obj.schemaVersion) ? migrateBackupToV3(obj) : obj;
}

/**
 * Valida un backup ya parseado (de cualquier formato soportado). No modifica el original y NUNCA lanza:
 * un archivo con una estructura inesperada es un backup no válido, no una excepción.
 * @returns {{ok:boolean, errors:string[], data:object|null, counts:object|null, migrated:boolean}}
 */
export function validateBackup(input) {
  try {
    return validateBackupUnsafe(input);
  } catch {
    return { ok: false, errors: ['El archivo tiene una estructura no válida.'], data: null, counts: null, migrated: false };
  }
}

function validateBackupUnsafe(input) {
  const errors = [];
  const fail = () => ({ ok: false, errors: errors.slice(0, MAX_ERRORS), data: null, counts: null, migrated: false });

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    errors.push('El archivo no contiene un backup válido.');
    return fail();
  }
  if (input.app !== APP_ID) errors.push('El archivo no es un backup de esta aplicación.');
  if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1) {
    errors.push('Falta la versión del esquema (schemaVersion).');
    return fail();
  }
  if (input.schemaVersion > SCHEMA_VERSION) {
    errors.push(`El backup es de una versión más reciente (${input.schemaVersion}) que la soportada (${SCHEMA_VERSION}). Actualiza la app.`);
    return fail();
  }

  const legacy = LEGACY_BACKUP_VERSIONS.includes(input.schemaVersion);
  for (const name of legacy ? LEGACY_COLLECTIONS : COLLECTIONS) {
    if (!Array.isArray(input[name])) errors.push(`Falta la lista «${name}».`);
  }
  const shape = firstNonObject(input, legacy ? LEGACY_COLLECTIONS : COLLECTIONS);
  if (shape) errors.push(shape);
  if (errors.length) return fail();

  const src = migrateBackup(input);
  const subjects = src.subjects.map((s) => normalizeSubject(s ?? {}));
  const blocks = src.blocks.map((b) => normalizeBlock(b ?? {}));
  const activities = src.activities.map((a) => normalizeActivity(a ?? {}));
  const exceptions = src.exceptions.map((x) => normalizeException({ ...(x ?? {}) }));
  const events = src.events.map((m) => normalizeEvent(m ?? {}));
  const categories = src.categories.map((c) => normalizeCategory(c ?? {}));
  const gymRoutine = src.gymRoutine.map((g) => ({ ...g }));
  const gymLog = src.gymLog.map((g) => ({ ...g }));
  const prefs = { ...DEFAULT_PREFS, ...(src.prefs ?? {}) };

  const note = (label, list) => list.forEach((msg) => errors.push(`${label}: ${msg}`));
  subjects.forEach((x, i) => note(`Asignatura ${i + 1}`, validateSubject(x)));
  blocks.forEach((x, i) => note(`Clase ${i + 1}`, validateBlock(x)));
  activities.forEach((x, i) => note(`Actividad ${i + 1}`, validateActivity(x)));
  exceptions.forEach((x, i) => note(`Excepción ${i + 1}`, validateException(x)));
  events.forEach((x, i) => note(`Evento ${i + 1}`, validateEvent(x)));
  categories.forEach((x, i) => note(`Categoría ${i + 1}`, validateCategory(x)));
  gymRoutine.forEach((x, i) => note(`Rutina ${i + 1}`, validateGymDay(x)));
  gymLog.forEach((x, i) => note(`Registro de gimnasio ${i + 1}`, validateGymLog(x)));
  note('Preferencias', validatePrefs(prefs));

  const unique = (label, list, key) => {
    const seen = new Set();
    for (const item of list) {
      if (seen.has(item[key])) errors.push(`${label}: identificador duplicado «${item[key]}».`);
      seen.add(item[key]);
    }
    return seen;
  };
  const subjectIds = unique('Asignaturas', subjects, 'id');
  const blockIds = unique('Clases', blocks, 'id');
  const activityIds = unique('Actividades', activities, 'id');
  unique('Excepciones', exceptions, 'id');
  unique('Eventos', events, 'id');
  const categoryIds = unique('Categorías', categories, 'id');
  unique('Rutina', gymRoutine, 'weekday');
  unique('Registro de gimnasio', gymLog, 'date');

  blocks.forEach((b) => {
    if (!subjectIds.has(b.subjectId)) errors.push(`Clase «${b.id}»: la asignatura no existe.`);
  });
  exceptions.forEach((x) => {
    if (x.blockId && !blockIds.has(x.blockId)) errors.push(`Excepción «${x.id}»: la clase no existe.`);
    if (x.activityId && !activityIds.has(x.activityId)) errors.push(`Excepción «${x.id}»: la actividad no existe.`);
  });
  events.forEach((m) => {
    if (m.subjectId && !subjectIds.has(m.subjectId)) errors.push(`Evento «${m.id}»: la asignatura no existe.`);
    if (!categoryIds.has(m.categoryId)) errors.push(`Evento «${m.id}»: la categoría no existe.`);
  });
  activities.forEach((a) => {
    if (!categoryIds.has(a.categoryId)) errors.push(`Actividad «${a.id}»: la categoría no existe.`);
  });

  if (errors.length) return fail();

  return {
    ok: true,
    errors: [],
    migrated: legacy,
    data: { subjects, blocks, activities, exceptions, events, categories, gymRoutine, gymLog, prefs },
    counts: {
      subjects: subjects.length,
      blocks: blocks.length,
      activities: activities.length,
      exceptions: exceptions.length,
      events: events.length,
      categories: categories.length,
      gymRoutine: gymRoutine.length,
      gymLog: gymLog.length,
    },
  };
}
