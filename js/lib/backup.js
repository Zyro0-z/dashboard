// Backup JSON: construcción, validación y migración (lógica pura).
//
// Formato 4 (actual): subjects, blocks, activities, exceptions, events, categories, gymRoutine, gymLog, templates,
// examPeriods, attendance, archives (índice) y archiveBodies (el contenido de cada archivo), prefs.
// Formatos 1, 2 y 3 (legado): se migran al importar, sin perder nada.

import { APP_ID, DEFAULT_PREFS, LEGACY_BACKUP_VERSIONS, SCHEMA_VERSION } from './constants.js';
import { stripSyncFields } from './merge.js';
import { migrateBackupToV4 } from './migrate.js';
import {
  firstNonObject, normalizeActivity, normalizeBlock, normalizeCategory, normalizeEvent, normalizeException, normalizeExamPeriod,
  normalizeSubject, normalizeTemplate, validateActivity, validateArchive, validateAttendance, validateBlock, validateCategory,
  validateEvent, validateException, validateExamPeriod, validateGymDay, validateGymLog, validatePrefs, validateSubject, validateTemplate,
} from './model.js';
import { validateArchiveBody } from './archive.js';

const COLLECTIONS = [
  'subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog',
  'templates', 'examPeriods', 'attendance', 'archives',
];
/** Listas que ya existían en el formato 3 (lo mínimo que debe traer un backup 3). */
const V3_LISTS = ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog'];
const LEGACY_COLLECTIONS = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
const MAX_ERRORS = 12;

const PREF_KEYS = ['theme', 'activeTerm', 'gymUrl', 'targets', 'alarmMin', 'backupDays'];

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
    templates: clean(data.templates ?? []),
    examPeriods: clean(data.examPeriods ?? []),
    attendance: clean(data.attendance ?? []),
    archives: clean(data.archives ?? []),
    archiveBodies: (data.archiveBodies ?? []).map(({ id, body }) => ({ id, body })),
    prefs: Object.fromEntries(PREF_KEYS.filter((k) => k in (data.prefs ?? {})).map((k) => [k, data.prefs[k]])),
  };
}

/**
 * Copia previa a una migración (`meta.preMigrationBackup`) → backup importable del formato que tenía entonces
 * (la importación lo migra como cualquier backup antiguo). Sin tombstones ni campos de sincronización. null si no es legible.
 */
export function snapshotToBackup(entry, exportedAt) {
  let state;
  try {
    state = JSON.parse(entry?.json);
  } catch {
    return null;
  }
  if (!state || typeof state !== 'object' || !Number.isInteger(entry.fromVersion)) return null;
  const out = { app: APP_ID, schemaVersion: entry.fromVersion, exportedAt };
  for (const [name, list] of Object.entries(state)) {
    if (Array.isArray(list)) out[name] = list.filter((r) => r && typeof r.deletedAt !== 'number').map(stripSyncFields);
  }
  return out;
}

/** Migra copias de formatos anteriores al actual. */
export function migrateBackup(obj) {
  return LEGACY_BACKUP_VERSIONS.includes(obj.schemaVersion) ? migrateBackupToV4(obj) : obj;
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
  const required = !legacy ? COLLECTIONS : input.schemaVersion >= 3 ? V3_LISTS : LEGACY_COLLECTIONS;
  for (const name of required) {
    if (!Array.isArray(input[name])) errors.push(`Falta la lista «${name}».`);
  }
  const shape = firstNonObject(input, required);
  if (shape) errors.push(shape);
  if (errors.length) return fail();
  if (input.archiveBodies !== undefined && !Array.isArray(input.archiveBodies)) errors.push('Falta la lista «archiveBodies».');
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
  const templates = src.templates.map((t) => normalizeTemplate(t ?? {}));
  const examPeriods = src.examPeriods.map((p) => normalizeExamPeriod(p ?? {}));
  const attendance = src.attendance.map((a) => ({ ...a }));
  const archives = src.archives.map((a) => ({ ...a }));
  const archiveBodies = (src.archiveBodies ?? []).map((b) => ({ id: b?.id, body: b?.body }));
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
  templates.forEach((x, i) => note(`Plantilla ${i + 1}`, validateTemplate(x)));
  examPeriods.forEach((x, i) => note(`Periodo ${i + 1}`, validateExamPeriod(x)));
  attendance.forEach((x, i) => note(`Asistencia ${i + 1}`, validateAttendance(x)));
  archives.forEach((x, i) => note(`Archivo ${i + 1}`, validateArchive(x)));
  archiveBodies.forEach((x, i) => note(`Contenido de archivo ${i + 1}`, validateArchiveBody(x.body, x.id)));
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
  const eventIds = new Set(events.map((m) => m.id));
  unique('Plantillas', templates, 'id');
  unique('Periodos', examPeriods, 'id');
  unique('Asistencia', attendance, 'key');
  const archiveIds = unique('Archivos', archives, 'id');
  unique('Contenido de archivos', archiveBodies, 'id');
  const categoryIds = unique('Categorías', categories, 'id');
  unique('Rutina', gymRoutine, 'weekday');
  unique('Registro de gimnasio', gymLog, 'date');

  blocks.forEach((b) => {
    if (!subjectIds.has(b.subjectId)) errors.push(`Clase «${b.id}»: la asignatura no existe.`);
  });
  exceptions.forEach((x) => {
    if (x.blockId && !blockIds.has(x.blockId)) errors.push(`Excepción «${x.id}»: la clase no existe.`);
    if (x.activityId && !activityIds.has(x.activityId)) errors.push(`Excepción «${x.id}»: la actividad no existe.`);
    if (x.eventId && !eventIds.has(x.eventId)) errors.push(`Excepción «${x.id}»: el evento no existe.`);
  });
  attendance.forEach((a) => {
    if (!blockIds.has(a.blockId)) errors.push(`Asistencia «${a.key}»: la clase no existe.`);
  });
  archiveBodies.forEach((b) => {
    if (!archiveIds.has(b.id)) errors.push(`Contenido de archivo «${b.id}»: no hay archivo con ese identificador.`);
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
    data: { subjects, blocks, activities, exceptions, events, categories, gymRoutine, gymLog, templates, examPeriods, attendance, archives, archiveBodies, prefs },
    counts: {
      subjects: subjects.length,
      blocks: blocks.length,
      activities: activities.length,
      exceptions: exceptions.length,
      events: events.length,
      categories: categories.length,
      gymRoutine: gymRoutine.length,
      gymLog: gymLog.length,
      templates: templates.length,
      examPeriods: examPeriods.length,
      attendance: attendance.length,
      archives: archives.length,
    },
  };
}
