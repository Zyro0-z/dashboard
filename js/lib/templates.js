// Duplicar eventos y plantillas (lógica pura). Una plantilla guarda título, categoría, hora y lugar; no fecha ni estado.

import { normalizeEvent, normalizeTemplate } from './model.js';

/** Copia de un evento listo para guardar: id nuevo, pendiente, sin nota ni subtareas hechas. `date` opcional (por defecto la misma). */
export function duplicateEvent(event, { id, date } = {}) {
  const base = event.occurrence?.base ?? event;
  return normalizeEvent({
    ...base,
    id,
    date: date === undefined ? base.date : date,
    status: 'pending',
    grade: null,
    checklist: (base.checklist ?? []).map((item, index) => ({ ...item, id: `${id}-c${index}`, done: false })),
  });
}

/** Plantilla a partir de un evento. */
export function templateFromEvent(event, { id }) {
  const base = event.occurrence?.base ?? event;
  return normalizeTemplate({ id, title: base.title, categoryId: base.categoryId, time: base.time, endTime: base.endTime, place: base.place });
}

/** Valores de un evento nuevo a partir de una plantilla (el resto, a los valores por defecto). */
export function eventFromTemplate(template, { id, date }) {
  return normalizeEvent({
    id,
    title: template.title,
    categoryId: template.categoryId,
    date,
    time: template.time,
    endTime: template.endTime,
    place: template.place,
    notes: '',
    status: 'pending',
    subjectId: null,
    weight: 0,
    grade: null,
    checklist: [],
  });
}

/** Plantillas ordenadas por título (sin distinguir mayúsculas). */
export const sortTemplates = (templates) => [...templates].sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
