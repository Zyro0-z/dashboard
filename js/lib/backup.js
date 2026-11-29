// Backup JSON: construcción, validación y migración (lógica pura).

import { APP_ID, DEFAULT_PREFS, SCHEMA_VERSION } from './constants.js';
import { stripSyncFields } from './merge.js';
import {
  normalizeBlock, normalizeException, normalizeMilestone, normalizeSubject,
  validateBlock, validateException, validateGymDay, validateGymLog, validateMilestone, validatePrefs, validateSubject,
} from './model.js';

const COLLECTIONS = ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'];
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
    exceptions: clean(data.exceptions),
    milestones: clean(data.milestones),
    gymRoutine: clean(data.gymRoutine),
    gymLog: clean(data.gymLog),
    prefs: Object.fromEntries(PREF_KEYS.filter((k) => k in (data.prefs ?? {})).map((k) => [k, data.prefs[k]])),
  };
}

/** Migra copias antiguas al esquema actual. Hoy solo existe la versión 1. */
export function migrateBackup(obj) {
  return obj;
}

/**
 * Valida un backup ya parseado. No modifica el original.
 * @returns {{ok:boolean, errors:string[], data:object|null, counts:object|null}}
 */
export function validateBackup(input) {
  const errors = [];
  const fail = () => ({ ok: false, errors: errors.slice(0, MAX_ERRORS), data: null, counts: null });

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
    errors.push(`El backup es de una versión más reciente (${input.schemaVersion}) que la soportada (${SCHEMA_VERSION}).`);
    return fail();
  }

  const src = migrateBackup(input);
  for (const name of COLLECTIONS) {
    if (!Array.isArray(src[name])) errors.push(`Falta la lista «${name}».`);
  }
  if (errors.length) return fail();

  const subjects = src.subjects.map((s) => normalizeSubject(s ?? {}));
  const blocks = src.blocks.map((b) => normalizeBlock(b ?? {}));
  const exceptions = src.exceptions.map((x) => normalizeException(x ?? {}));
  const milestones = src.milestones.map((m) => normalizeMilestone(m ?? {}));
  const gymRoutine = src.gymRoutine.map((g) => ({ ...g }));
  const gymLog = src.gymLog.map((g) => ({ ...g }));
  const prefs = { ...DEFAULT_PREFS, ...(src.prefs ?? {}) };

  const note = (label, list) => list.forEach((msg) => errors.push(`${label}: ${msg}`));
  subjects.forEach((x, i) => note(`Asignatura ${i + 1}`, validateSubject(x)));
  blocks.forEach((x, i) => note(`Bloque ${i + 1}`, validateBlock(x)));
  exceptions.forEach((x, i) => note(`Excepción ${i + 1}`, validateException(x)));
  milestones.forEach((x, i) => note(`Hito ${i + 1}`, validateMilestone(x)));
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
  const blockIds = unique('Bloques', blocks, 'id');
  unique('Excepciones', exceptions, 'id');
  unique('Hitos', milestones, 'id');
  unique('Rutina', gymRoutine, 'weekday');
  unique('Registro de gimnasio', gymLog, 'date');

  blocks.forEach((b) => {
    if (!subjectIds.has(b.subjectId)) errors.push(`Bloque «${b.id}»: la asignatura no existe.`);
  });
  exceptions.forEach((x) => {
    if (x.blockId && !blockIds.has(x.blockId)) errors.push(`Excepción «${x.id}»: el bloque no existe.`);
  });
  milestones.forEach((m) => {
    if (!subjectIds.has(m.subjectId)) errors.push(`Hito «${m.id}»: la asignatura no existe.`);
  });

  if (errors.length) return fail();

  return {
    ok: true,
    errors: [],
    data: { subjects, blocks, exceptions, milestones, gymRoutine, gymLog, prefs },
    counts: {
      subjects: subjects.length,
      blocks: blocks.length,
      exceptions: exceptions.length,
      milestones: milestones.length,
      gymRoutine: gymRoutine.length,
      gymLog: gymLog.length,
    },
  };
}
