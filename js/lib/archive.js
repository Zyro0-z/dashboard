// Archivo de histórico (lógica pura). Resuelve el techo de 1 MB de data.json (CC-021 / CC-045).
//
// Diseño:
//  - En data.json solo queda el ÍNDICE (`archives`: etiqueta, ámbito, recuentos). Es un registro más del merge LWW con
//    tombstones, así que se sincroniza y se fusiona como el resto.
//  - El CONTENIDO de cada archivo vive en su propio fichero `archive/<id>.json` del repositorio de datos. Es inmutable
//    (el id es único), así que nunca hay conflicto de fusión: se sube una vez y las demás se lo descargan.
//  - Lo archivado sale de los stores vivos con un tombstone «delgado» ({clave, deletedAt, updatedAt, archiveId}):
//    propaga el borrado a los demás dispositivos sin dejar el contenido en data.json, y la papelera lo ignora.
//  - Cada cuerpo lleva `schemaVersion`: la guardia de versión de la sync (data.json) ya impide que un cliente antiguo
//    llegue hasta los archivos; un cuerpo más nuevo que el cliente se rechaza igualmente.
//
// Ámbitos:
//  - `term`:   las asignaturas de un cuatrimestre y todo lo que cuelga de ellas (clases, excepciones de esas clases,
//              eventos con esa asignatura y asistencia).
//  - `before`: histórico anterior a una fecha SIN afectar a lo que se calcula: eventos hechos sin asignatura, registros de
//              gimnasio, festivos y periodos de examen ya terminados.

import { ARCHIVE_DIR, ARCHIVE_MAX_BYTES, SYNC_SCHEMA_VERSION, TERM_LABELS } from './constants.js';
import { addDays, formatDate, parseDate } from './dates.js';
import {
  isPlainObject, validateAttendance, validateBlock, validateEvent, validateException, validateExamPeriod, validateGymLog, validateSubject,
} from './model.js';

export const ARCHIVE_APP_ID = 'dashboard-personal-archive';
/** Stores cuyo contenido puede ir a un archivo, y la clave de cada uno. */
export const BODY_KEYS = {
  subjects: 'id',
  blocks: 'id',
  exceptions: 'id',
  events: 'id',
  gymLog: 'date',
  attendance: 'key',
  examPeriods: 'id',
};
export const BODY_STORES = Object.keys(BODY_KEYS);

const VALIDATORS = {
  subjects: validateSubject,
  blocks: validateBlock,
  exceptions: validateException,
  events: validateEvent,
  gymLog: validateGymLog,
  attendance: validateAttendance,
  examPeriods: validateExamPeriod,
};

/** Curso académico de una fecha: de septiembre a agosto. '2026-10-05' → '2026-27'. */
export function courseOf(date) {
  const { y, m } = parseDate(date);
  const start = m >= 9 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Etiqueta por defecto de un archivo. */
export function defaultLabel(spec, selection, today) {
  if (spec.scope === 'term') {
    const dates = (selection.events ?? []).map((e) => e.date).filter(Boolean).sort();
    const course = courseOf(dates[0] ?? today);
    return `${TERM_LABELS[spec.term] ?? spec.term} ${course}`;
  }
  return `Antes de ${spec.before}`;
}

const live = (r) => typeof r.deletedAt !== 'number';

/**
 * Qué registros (vivos) entran en un archivo.
 * @param {object} state  { subjects, blocks, exceptions, events, gymLog, attendance, examPeriods, … } (solo vivos)
 * @param {{scope:'term', term:string}|{scope:'before', before:string}} spec
 */
export function selectForArchive(state, spec) {
  const all = (name) => (state[name] ?? []).filter(live);
  const out = Object.fromEntries(BODY_STORES.map((name) => [name, []]));
  if (spec.scope === 'term') {
    out.subjects = all('subjects').filter((s) => s.term === spec.term);
    const subjectIds = new Set(out.subjects.map((s) => s.id));
    out.blocks = all('blocks').filter((b) => subjectIds.has(b.subjectId));
    const blockIds = new Set(out.blocks.map((b) => b.id));
    out.exceptions = all('exceptions').filter((x) => x.blockId && blockIds.has(x.blockId));
    out.events = all('events').filter((e) => e.subjectId && subjectIds.has(e.subjectId));
    out.attendance = all('attendance').filter((a) => blockIds.has(a.blockId));
  } else if (spec.scope === 'before') {
    const { before } = spec;
    out.events = all('events').filter((e) => e.date !== null && e.date !== undefined && !e.subjectId && !e.repeat && e.status === 'done' && (e.endDate ?? e.date) < before);
    out.gymLog = all('gymLog').filter((g) => g.date < before);
    out.exceptions = all('exceptions').filter((x) => x.kind === 'holiday' && x.date < before);
    out.examPeriods = all('examPeriods').filter((p) => p.end < before);
  }
  return out;
}

export const countSelection = (selection) => Object.fromEntries(BODY_STORES.map((name) => [name, (selection[name] ?? []).length]));
export const totalCount = (selection) => Object.values(countSelection(selection)).reduce((sum, n) => sum + n, 0);

/** Contenido de un archivo: cabecera + registros tal como estaban (vivos). */
export function buildArchiveBody({ id, label, scope, createdAt }, selection) {
  const body = { app: ARCHIVE_APP_ID, schemaVersion: SYNC_SCHEMA_VERSION, id, label, scope, createdAt };
  for (const name of BODY_STORES) body[name] = (selection[name] ?? []).map((r) => ({ ...r }));
  return body;
}

export const serializeBody = (body) => `${JSON.stringify(body)}\n`;
export const bodyBytes = (body) => new TextEncoder().encode(serializeBody(body)).length;
export const fitsLimit = (body) => bodyBytes(body) <= ARCHIVE_MAX_BYTES;

/** Registro del índice (`archives`) de un archivo. */
export function buildArchiveRecord({ id, label, spec, createdAt }, selection, body) {
  return {
    id,
    label,
    scope: spec.scope,
    term: spec.scope === 'term' ? spec.term : null,
    before: spec.scope === 'before' ? spec.before : null,
    createdAt,
    counts: countSelection(selection),
    bytes: bodyBytes(body),
  };
}

const MAX_BODY_ERRORS = 8;

/** Errores de un contenido de archivo (de la nube, de un backup…). Lista vacía = válido. `id` opcional: debe coincidir. */
export function validateArchiveBody(body, id) {
  if (!isPlainObject(body)) return ['El contenido del archivo no es un objeto.'];
  const errors = [];
  if (body.app !== ARCHIVE_APP_ID) errors.push('El contenido no pertenece a esta aplicación.');
  if (!Number.isInteger(body.schemaVersion) || body.schemaVersion < 4) errors.push('La versión del archivo no es válida.');
  else if (body.schemaVersion > SYNC_SCHEMA_VERSION) errors.push('Archivo creado con una versión más reciente de la app.');
  if (id !== undefined && body.id !== id) errors.push('El identificador del archivo no coincide.');
  for (const name of BODY_STORES) {
    const list = body[name];
    if (!Array.isArray(list)) {
      errors.push(`Falta la lista «${name}».`);
      continue;
    }
    list.forEach((record, index) => {
      if (!isPlainObject(record)) errors.push(`${name}[${index}]: no es un objeto.`);
      else if (typeof record.deletedAt === 'number') errors.push(`${name}[${index}]: es un registro borrado.`);
      else if (errors.length < MAX_BODY_ERRORS) for (const problem of VALIDATORS[name](record)) errors.push(`${name}[${index}]: ${problem}`);
    });
  }
  return errors.slice(0, MAX_BODY_ERRORS);
}

/**
 * Padres que faltan para restaurar un contenido: lo que referencia y no está ni en el propio archivo ni vivo ahora.
 * @returns {string[]} mensajes (vacío = se puede restaurar)
 */
export function missingParents(body, liveState) {
  const ids = (name, extra = []) => new Set([...(liveState[name] ?? []).filter(live).map((r) => r.id), ...extra.map((r) => r.id)]);
  const subjects = ids('subjects', body.subjects);
  const blocks = ids('blocks', body.blocks);
  const missing = new Set();
  for (const b of body.blocks) if (!subjects.has(b.subjectId)) missing.add('una asignatura');
  for (const e of body.events) if (e.subjectId && !subjects.has(e.subjectId)) missing.add('una asignatura');
  for (const x of body.exceptions) if (x.blockId && !blocks.has(x.blockId)) missing.add('una clase');
  for (const a of body.attendance) if (!blocks.has(a.blockId)) missing.add('una clase');
  return [...missing];
}

/** Años (1 de enero) que se ofrecen como corte del archivo de histórico: hasta el de este año, empezando por el del dato más antiguo. */
export function cutoffOptions(state, today) {
  const dates = [
    ...(state.events ?? []).filter((e) => e.date).map((e) => e.date),
    ...(state.gymLog ?? []).map((g) => g.date),
  ].filter(Boolean).sort();
  if (!dates.length) return [];
  const thisYear = parseDate(today).y;
  const first = parseDate(dates[0]).y;
  const options = [];
  for (let y = first + 1; y <= thisYear; y++) options.push(formatDate({ y, m: 1, d: 1 }));
  return options;
}

/** Día anterior al corte (para mostrar «hasta»). */
export const dayBefore = (date) => addDays(date, -1);

/** Ruta del contenido de un archivo en el repositorio de datos. */
export const archivePath = (id) => `${ARCHIVE_DIR}/${id}.json`;
