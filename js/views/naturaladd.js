// Añadir rápido (botón del rayo): una sola línea en lenguaje natural, escrita o dictada con el micrófono del teclado.
// «práctica de coche mañana a la 1:30» → evento con fecha, hora y categoría. Lo no entendido queda en el título.

import { sortCategories } from '../lib/categories.js';
import { now } from '../lib/clock.js';
import { addDays, capitalize, formatLongDate } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { normalizeEvent, validateEvent } from '../lib/model.js';
import { parseQuick } from '../lib/quickparse.js';
import * as store from '../state/store.js';
import { byId, role, setData, setVisible } from '../ui/dom.js';
import { attempt } from '../ui/guard.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

export const EXAMPLE = 'práctica de coche mañana a la 1:30';

/** «Hoy · 13:30», «Mañana», «Viernes, 4 de diciembre · 10:00»; sin fecha: «Sin fecha». */
export function whenLabel(date, time, today) {
  if (!date) return 'Sin fecha';
  const day = date === today ? 'Hoy' : date === addDays(today, 1) ? 'Mañana' : capitalize(formatLongDate(date));
  return time ? `${day} · ${time}` : day;
}

/** Evento que saldría de un texto: fecha (hoy si solo hay hora), hora y categoría detectada (o «Otro»). */
export function planFromText(text, { today, categories, subjects }) {
  const parsed = parseQuick(text, { today, categories, subjects });
  // Sin categoría reconocida: «Otro» (neutra), nunca la primera de la lista (sería «Examen» y se vería como un examen).
  const category = categories.find((c) => c.id === parsed.categoryId) ?? categories.find((c) => c.id === 'cat-other') ?? categories.find((c) => !c.graded && c.emphasis !== 'high') ?? categories[0] ?? null;
  const date = parsed.date ?? (parsed.time ? today : null);
  const subjectId = category?.graded ? parsed.subjectId : null;
  return { parsed, category, date, time: date ? parsed.time : '', endTime: date ? parsed.endTime : '', subjectId };
}

export function initNaturalAdd() {
  const sheet = byId('sheet-natural');
  const form = byId('form-natural');
  const input = form.elements.namedItem('text');
  const error = role(sheet, 'error');
  let plan = null;

  const context = () => {
    const ctx = store.context();
    return { today: now().date, categories: sortCategories(ctx.categories), subjects: ctx.termSubjects};
  };

  function render() {
    error.hidden = true;
    const text = input.value.trim();
    if (!text) {
      plan = null;
      setData(sheet, { result: 'idle' });
      return;
    }
    const ctx = context();
    plan = planFromText(text, ctx);
    setData(sheet, { result: 'ready' });
    role(sheet, 'natural-title').textContent = plan.parsed.title;
    role(sheet, 'natural-when').textContent = whenLabel(plan.date, plan.time, ctx.today);
    role(sheet, 'natural-category').textContent = plan.category?.name ?? '';
    setVisible(role(sheet, 'natural-category'), Boolean(plan.category));
    const end = plan.endTime ? ` – ${plan.endTime}` : '';
    if (end) role(sheet, 'natural-when').textContent += end;
  }
  input.addEventListener('input', render);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    render();
    if (!plan || !plan.parsed.title) {
      error.textContent = 'Escribe qué quieres añadir.';
      error.hidden = false;
      input.focus({ preventScroll: true });
      return;
    }
    if (!plan.category) {
      error.textContent = 'Crea una categoría.';
      error.hidden = false;
      return;
    }
    const record = normalizeEvent({
      id: newId('e'),
      title: plan.parsed.title,
      categoryId: plan.category.id,
      date: plan.date,
      time: plan.time,
      endTime: plan.endTime,
      place: '',
      notes: '',
      status: 'pending',
      subjectId: plan.subjectId,
      weight: 0,
      grade: null,
      checklist: [],
    });
    const errors = validateEvent(record);
    if (errors.length) {
      error.textContent = errors[0];
      error.hidden = false;
      return;
    }
    const saved = await attempt(sheet, () => store.saveEvent(record));
    if (!saved.ok) return;
    closeSheet('sheet-natural');
    showToast(`Añadido: ${record.title} · ${whenLabel(record.date, record.time, now().date)}`, {
      action: { label: 'Deshacer', onClick: async () => (await store.deleteEvent(record.id))() },
    });
  });

  role(sheet, 'cancel').addEventListener('click', () => closeSheet('sheet-natural'));

  function open(trigger) {
    input.value = '';
    plan = null;
    error.hidden = true;
    setData(sheet, { result: 'idle' });
    openSheet('sheet-natural', { trigger });
  }

  byId('fab-quick').addEventListener('click', (event) => open(event.currentTarget));
  return open;
}
