// Papelera (lógica pura): los borrados son tombstones con su contenido completo, así que se pueden restaurar mientras
// no pasen los 90 días de retención. Una cascada (p. ej. borrar una asignatura) forma UNA entrada con sus dependientes.
//
// No se listan: los tombstones delgados (vaciados con «Vaciar» o archivados), los de reemplazos masivos (importar,
// vaciar datos, datos de ejemplo: `bulk`) ni los de gimnasio y asistencia. Un hijo cuyo padre sigue borrado sin ser de la
// misma cascada no aparece hasta que se restaura el padre (restaurarlo antes lo borraría de nuevo la sincronización).

import { RETENTION_MS } from './merge.js';
import { isTombstone } from './merge.js';

export const TRASH_STORES = ['subjects', 'blocks', 'activities', 'events', 'categories', 'templates', 'examPeriods', 'exceptions'];
/** Orden de restauración (padres antes que hijos). */
export const TRASH_RESTORE_ORDER = ['categories', 'subjects', 'activities', 'blocks', 'events', 'templates', 'examPeriods', 'exceptions'];
/** Dos borrados con menos de este margen (ms) pertenecen a la misma cascada. */
export const CASCADE_WINDOW_MS = 2000;

const keyOf = (record) => record.id;

/** Padre de un registro: [store, id] o null. */
function parentOf(store, record) {
  if (store === 'blocks') return ['subjects', record.subjectId];
  if (store === 'events' && record.subjectId) return ['subjects', record.subjectId];
  if (store === 'exceptions') {
    if (record.blockId) return ['blocks', record.blockId];
    if (record.activityId) return ['activities', record.activityId];
    if (record.eventId) return ['events', record.eventId];
  }
  return null;
}

const eligible = (record, now) =>
  isTombstone(record) && !record.purged && !record.archiveId && !record.bulk && now - record.deletedAt <= RETENTION_MS;

/**
 * @param {Record<string, object[]>} raw  todos los registros (tombstones incluidos) por store
 * @param {number} now
 * @returns {{id:string, store:string, key:string, record:object, deletedAt:number, members:{store:string, record:object}[]}[]}
 *   más recientes primero
 */
export function trashEntries(raw, now) {
  const byKey = new Map();
  for (const store of TRASH_STORES) for (const record of raw[store] ?? []) byKey.set(`${store}:${keyOf(record)}`, [store, record]);

  /** Sube por la cadena de padres mientras sean de la misma cascada. Devuelve la raíz o null si el registro no es visible. */
  const rootOf = (store, record) => {
    let current = [store, record];
    for (let depth = 0; depth < 5; depth++) {
      const parent = parentOf(current[0], current[1]);
      if (!parent) return current;
      const found = byKey.get(`${parent[0]}:${parent[1]}`);
      if (!found) return null; // padre purgado o inexistente: no se puede restaurar
      if (!isTombstone(found[1])) return current; // padre vivo: este es una raíz
      if (!eligible(found[1], now) || Math.abs(found[1].deletedAt - current[1].deletedAt) > CASCADE_WINDOW_MS) return null;
      current = found;
    }
    return null;
  };

  const entries = new Map();
  for (const [store, record] of byKey.values()) {
    if (!eligible(record, now)) continue;
    const root = rootOf(store, record);
    if (!root) continue;
    const id = `${root[0]}:${keyOf(root[1])}`;
    if (!entries.has(id)) entries.set(id, { id, store: root[0], key: keyOf(root[1]), record: root[1], deletedAt: root[1].deletedAt, members: [] });
    if (root[1] !== record) entries.get(id).members.push({ store, record });
  }
  return [...entries.values()].sort((a, b) => b.deletedAt - a.deletedAt || a.id.localeCompare(b.id));
}

/** Registros que devuelve restaurar una entrada: { store: [tombstones] } (el repo los reescribe vivos con sello nuevo). */
export function entrySnapshot(entry) {
  const snapshot = { [entry.store]: [entry.record] };
  for (const { store, record } of entry.members) (snapshot[store] ??= []).push(record);
  return snapshot;
}

/** Título legible de una entrada (el contexto aporta los nombres de las asignaturas vivas o borradas). */
export function entryTitle(entry, { subjectName = () => '' } = {}) {
  const r = entry.record;
  switch (entry.store) {
    case 'events': case 'activities': case 'templates': return r.title;
    case 'subjects': case 'categories': return r.name;
    case 'blocks': return `${subjectName(r.subjectId)} ${r.start}`.trim();
    case 'examPeriods': return r.name || `${r.start}`;
    case 'exceptions': return r.label || `${r.date}`;
    default: return '';
  }
}

export const countEntries = (entries) => entries.length;
