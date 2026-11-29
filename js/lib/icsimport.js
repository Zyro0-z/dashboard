// Plan de importación de un .ics: convierte lo leído (icsparse.js) en eventos de la app, detecta duplicados por UID, mapea
// categorías y cuenta lo que pasaría al confirmar. Puro: no escribe nada.

import { normalizeEvent, normalizeException, validateEvent, validateException } from './model.js';

const strip = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** FNV-1a de 32 bits en base 36 (identificador estable para un UID ajeno). */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const OWN_UID = /^([A-Za-z0-9_-]{1,64})@panel-personal$/;

/** Id del evento para un UID: los exportados por la app vuelven a su id (así se detecta el duplicado). */
export function eventIdFor(item) {
  const own = OWN_UID.exec(item.uid ?? '');
  if (own) return own[1];
  return `i-${hash(item.uid || `${item.title}|${item.date}|${item.time ?? ''}`)}${item.uid ? '' : 'n'}`.slice(0, 64);
}

/** Categorías de origen distintas, con el destino por defecto en la app. */
export function sourceCategories(items, categories, overrides = {}) {
  const byName = new Map(categories.map((c) => [strip(c.name), c.id]));
  const fallback = categories.find((c) => c.id === 'cat-other')?.id ?? categories[0]?.id ?? null;
  const out = new Map();
  const names = items.flatMap((i) => (i.categories.length ? [i.categories[0]] : ['']));
  for (const name of names) {
    if (out.has(name)) continue;
    out.set(name, { name, count: 0, target: overrides[name] ?? byName.get(strip(name)) ?? fallback, matched: byName.has(strip(name)) });
  }
  for (const name of names) out.get(name).count += 1;
  return [...out.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * @param {{events: object[], skipped: object, notes: object}} parsed  resultado de parseICS
 * @param {{existingEvents?: object[], categories: object[], categoryOverrides?: Record<string,string>}} context
 * @returns {{items: {event: object, exceptions: object[]}[], duplicates: number, invalid: {title:string, reason:string}[], counts: object, mapping: object[]}}
 */
export function planImport(parsed, { existingEvents = [], categories, categoryOverrides = {} }) {
  const existing = new Set(existingEvents.filter((e) => typeof e.deletedAt !== 'number').map((e) => e.id));
  const mapping = sourceCategories(parsed.events, categories, categoryOverrides);
  const target = new Map(mapping.map((m) => [m.name, m.target]));
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const seen = new Set();
  const items = [];
  const invalid = [...parsed.skipped.invalid];
  let duplicates = 0;

  for (const raw of parsed.events) {
    const id = eventIdFor(raw);
    if (existing.has(id) || seen.has(id)) {
      duplicates += 1;
      continue;
    }
    seen.add(id);
    const categoryId = target.get(raw.categories[0] ?? '');
    // «Categoría: título» (formato de la propia exportación) vuelve a título sin prefijo.
    const prefix = `${catName.get(categoryId)}: `;
    const title = raw.title.startsWith(prefix) && raw.title.length > prefix.length ? raw.title.slice(prefix.length) : raw.title;
    const event = normalizeEvent({
      id, title, categoryId, date: raw.date, endDate: raw.endDate, time: raw.time, endTime: raw.endTime, repeat: raw.repeat,
      place: raw.place, notes: raw.notes, status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [],
    });
    const errors = validateEvent(event);
    if (errors.length) {
      invalid.push({ title: raw.title.slice(0, 60), reason: errors[0] });
      continue;
    }
    const exceptions = [];
    for (const [index, x] of raw.exceptions.entries()) {
      const exception = normalizeException({
        id: `${id}-x${index}`.slice(0, 64), eventId: id, date: x.date, kind: x.kind, toDate: x.toDate ?? null, room: x.room ?? '', start: x.start ?? '', end: x.end ?? '',
      });
      if (validateException(exception).length === 0) exceptions.push(exception);
    }
    items.push({ event, exceptions });
  }

  const events = items.map((i) => i.event);
  const counts = {
    total: parsed.events.length + parsed.skipped.cancelled + parsed.skipped.invalid.length,
    toImport: items.length,
    duplicates,
    cancelled: parsed.skipped.cancelled,
    invalid: invalid.length,
    recurring: events.filter((e) => e.repeat).length,
    multiDay: events.filter((e) => e.endDate).length,
    allDay: events.filter((e) => !e.time).length,
    exceptions: items.reduce((n, i) => n + i.exceptions.length, 0),
    converted: parsed.notes.converted,
    truncated: parsed.notes.truncated,
    expanded: parsed.notes.expanded,
    unsupportedRepeat: parsed.notes.unsupportedRepeat,
  };
  return { items, duplicates, invalid, counts, mapping };
}
