// Formularios en sheets: evento, asignatura, clase, actividad, excepción y categoría.
// Los controles se leen por su atributo `name`; el resto de elementos, por id o data-role.
// Cada sheet tiene cabecera, cuerpo (el <form>) y pie (errores + acciones, siempre visible).

import { categoryOf, categoryUsage, nextCategoryOrder, sortCategories } from '../lib/categories.js';
import {
  CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_ICON_LABELS, CLASS_TYPE_LABELS,
} from '../lib/constants.js';
import { now, utcStamp } from '../lib/clock.js';
import { alarmFromPref, buildEventICS } from '../lib/ics.js';
import { shareOrDownload } from '../ui/share.js';
import { baseOf } from '../lib/events.js';
import { duplicateEvent, templateFromEvent } from '../lib/templates.js';
import { changedSince } from '../lib/merge.js';
import { isoWeekday } from '../lib/dates.js';
import { formatNumber, parseDecimal } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import {
  findDuplicateException, normalizeActivity, normalizeBlock, normalizeCategory, normalizeEvent, normalizeException,
  normalizeSubject,
  validateActivity, validateBlock, validateCategory, validateEvent, validateException, validateSubject, validateTemplate,
} from '../lib/model.js';
import * as store from '../state/store.js';
import {
  bindChoice, bindMore, bindMulti, bindSwitch, bindTimeSwitch, chipList,
} from '../ui/chips.js';
import { byId, clone, role, setData, setVisible } from '../ui/dom.js';
import { attempt, showFormErrors, watchInvalid } from '../ui/guard.js';
import { closeSheet, confirmDialog, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

/**
 * CC-005: si el registro cambió desde que se abrió el sheet (otra pestaña o la nube), el primer «Guardar» avisa
 * y el siguiente sobrescribe. Devuelve true si hay que detener este guardado.
 */
function staleCheck(sheet, draft, current) {
  if (!draft.existing || !changedSince(draft.stamp, current)) return false;
  draft.stamp = current.updatedAt;
  const el = role(sheet, 'error');
  el.textContent = 'Ha cambiado en otro sitio. Guardar de nuevo para sobrescribir.';
  el.hidden = false;
  return true;
}

/** Guarda y cierra; si falla el sheet sigue abierto con el motivo en su pie. */
async function save(sheet, sheetId, action) {
  const result = await attempt(sheet, action);
  if (!result.ok) return;
  closeSheet(sheetId);
  showToast('Guardado.');
}

/** Borra sin confirmar y ofrece «Deshacer» (los borrados son tombstones: se pueden restaurar). */
async function removeUndoable(sheet, sheetId, action, text) {
  const result = await attempt(sheet, action, 'No se pudo eliminar.');
  if (!result.ok) return;
  closeSheet(sheetId);
  showToast(text, { action: { label: 'Deshacer', onClick: result.value } });
}

const field = (form, name) => form.elements.namedItem(name);

/** Asignaturas del cuatrimestre activo (más la ya asignada, si es de otro) como ítems de chip. */
function subjectItems(selectedId) {
  const { term } = store.context();
  return [...store.state.subjects]
    .filter((s) => s.term === term || s.id === selectedId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s) => ({ value: s.id, label: s.code, subject: s.color }));
}

const categoryItems = (list) => sortCategories(list).map((c) => ({ value: c.id, label: c.name, icon: c.icon, cat: c.color }));

// =====================================================================
// EVENTO
// =====================================================================

export function initEventForm() {
  const sheet = byId('sheet-event');
  const form = byId('form-event');
  watchInvalid(form);
  const status = bindChoice(form, 'status');
  const more = bindMore(form);
  const time = bindTimeSwitch(form, 'time', { onChange: syncEnd });
  const repeat = bindChoice(form, 'repeat', { onChange: () => syncRepeat() });
  const undated = bindSwitch(role(form, 'undated-switch'), { onChange: () => syncUndated() });
  let categoryList = [];
  const categories = chipList(byId('ev-categories'), { onChange: syncGraded });
  const subjects = chipList(byId('ev-subjects'), { allowEmpty: true });
  const list = role(form, 'checklist');
  const newItem = role(form, 'checklist-new');
  let draft = null;

  function syncEnd() {
    const end = field(form, 'endTime');
    end.disabled = !time.isOn();
    if (!time.isOn()) end.value = '';
  }

  function syncRepeat() {
    setVisible(role(form, 'repeat-options'), (repeat.get() ?? 'none') !== 'none');
  }

  function syncUndated() {
    const off = undated.get();
    setVisible(role(form, 'dated-fields'), !off);
    setVisible(role(form, 'dated-more'), !off);
    field(form, 'endTime').disabled = off || !time.isOn();
  }

  /** Acciones sobre UNA ocurrencia de un evento recurrente: excepciones por fecha original (no tocan la serie). */
  function occurrenceAction(run, text) {
    return async () => {
      const result = await attempt(sheet, run, 'No se pudo guardar.');
      if (!result.ok) return;
      closeSheet('sheet-event');
      showToast(text, { action: { label: 'Deshacer', onClick: result.value } });
    };
  }

  function newOccurrenceException(kind, extra = {}) {
    return {
      id: newId('x'), eventId: draft.id, date: draft.occurrence.baseDate, kind,
      blockId: null, activityId: null, toDate: null, room: '', start: '', end: '', label: '', ...extra,
    };
  }

  role(form, 'occ-skip').addEventListener('click', occurrenceAction(async () => {
    const exception = newOccurrenceException('cancel');
    await store.saveException(exception);
    return async () => { await store.deleteException(exception.id); };
  }, 'Saltada.'));
  role(form, 'occ-done').addEventListener('click', occurrenceAction(
    () => store.setEventStatus(draft.id, 'done', draft.occurrence.baseDate),
    'Hecha.',
  ));
  role(form, 'occ-move').addEventListener('click', async () => {
    const toDate = field(form, 'occMove').value;
    const previous = store.state.exceptions.find((x) => x.eventId === draft.id && x.date === draft.occurrence.baseDate && x.kind === 'move');
    const exception = { ...(previous ?? newOccurrenceException('move')), toDate };
    const errors = validateException(exception);
    if (toDate && toDate === draft.occurrence.baseDate) errors.push('La fecha no cambia.');
    showFormErrors(sheet, form, 'event', errors);
    if (errors.length) return;
    await occurrenceAction(async () => {
      await store.saveException(exception);
      return async () => (previous ? store.saveException(previous) : store.deleteException(exception.id));
    }, 'Movida.')();
  });

  function syncGraded() {
    const category = categoryList.find((c) => c.id === categories.get());
    setVisible(role(form, 'graded-fields'), Boolean(category?.graded));
  }

  function renderChecklist() {
    list.replaceChildren(
      ...draft.checklist.map((item) => {
        const row = clone('tpl-checklist-edit-item');
        setData(row, { state: item.done ? 'done' : 'todo' });
        const toggle = role(row, 'toggle');
        const text = role(row, 'text');
        toggle.checked = item.done;
        text.value = item.text;
        toggle.addEventListener('change', () => {
          item.done = toggle.checked;
          setData(row, { state: item.done ? 'done' : 'todo' });
        });
        text.addEventListener('input', () => {
          item.text = text.value;
        });
        role(row, 'remove').addEventListener('click', () => {
          draft.checklist = draft.checklist.filter((i) => i !== item);
          renderChecklist();
        });
        return row;
      }),
    );
  }

  function addItem() {
    const text = newItem.value.trim();
    if (!text) return;
    draft.checklist.push({ id: newId('c'), text, done: false });
    newItem.value = '';
    renderChecklist();
  }
  role(form, 'checklist-add').addEventListener('click', addItem);
  newItem.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addItem();
    }
  });

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    await removeUndoable(sheet, 'sheet-event', () => store.deleteEvent(draft.id), 'Evento eliminado.');
  });

  // «Añadir al Calendario»: .ics de ESTE evento (con sus excepciones si es recurrente) y la alarma configurada.
  role(sheet, 'add-calendar').addEventListener('click', async () => {
    const source = store.state.events.find((r) => r.id === draft?.id);
    if (!source) return;
    const { subjects, categories, exceptions, prefs } = store.state;
    const content = buildEventICS(source, { subjects, categories, exceptions }, { stamp: utcStamp(), alarmMin: alarmFromPref(prefs.alarmMin) });
    if (!content) {
      showToast('Sin fecha.', { kind: 'error' });
      return;
    }
    const result = await shareOrDownload({ filename: `${source.id}.ics`, mime: 'text/calendar', content });
    if (result !== 'cancelled') showToast(result === 'shared' ? 'Compartido.' : 'Descargado.');
  });

  // Duplicar: guarda la copia (pendiente, misma fecha) y la deja abierta para cambiarle lo que haga falta.
  let reopen = () => {};
  role(sheet, 'duplicate').addEventListener('click', async () => {
    const source = store.state.events.find((r) => r.id === draft?.id);
    if (!source) return;
    const copy = duplicateEvent(source, { id: newId('e') });
    const result = await attempt(sheet, () => store.saveEvent(copy), 'No se pudo duplicar.');
    if (!result.ok) return;
    showToast('Duplicado.');
    reopen(copy);
  });
  role(sheet, 'save-template').addEventListener('click', async () => {
    const source = store.state.events.find((r) => r.id === draft?.id);
    if (!source) return;
    const template = templateFromEvent(source, { id: newId('t') });
    const errors = validateTemplate(template);
    if (errors.length) return showFormErrors(sheet, form, 'event', errors);
    const result = await attempt(sheet, () => store.saveTemplate(template), 'No se pudo guardar.');
    if (result.ok) showToast('Plantilla guardada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const weightText = field(form, 'weight').value;
    const gradeText = field(form, 'grade').value;
    const record = normalizeEvent({
      id: draft.id,
      title: field(form, 'title').value,
      categoryId: categories.get(),
      date: undated.get() ? null : field(form, 'date').value,
      endDate: undated.get() ? null : field(form, 'endDate').value || null,
      repeat: undated.get() || (repeat.get() ?? 'none') === 'none' ? null : {
        freq: repeat.get(), every: Number(field(form, 'repeatEvery').value || 1), until: field(form, 'repeatUntil').value || null,
      },
      time: time.get(),
      endTime: time.isOn() ? field(form, 'endTime').value : '',
      place: field(form, 'place').value,
      notes: field(form, 'notes').value,
      status: status.get(),
      subjectId: subjects.get(),
      weight: parseDecimal(weightText) ?? 0,
      grade: parseDecimal(gradeText),
      checklist: draft.checklist,
    });
    const errors = validateEvent(record);
    if (weightText.trim() !== '' && parseDecimal(weightText) === null) errors.push('Peso no válido.');
    if (gradeText.trim() !== '' && parseDecimal(gradeText) === null) errors.push('Nota no válida.');
    showFormErrors(sheet, form, 'event', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.events.find((r) => r.id === draft.id))) return;
    store.setUi({ lastCategoryId: record.categoryId });
    await save(sheet, 'sheet-event', () => store.saveEvent(record));
  });

  /** event: existente o null. preset: {date, categoryId} al crear. */
  function open(shown, trigger, preset = {}) {
    // `shown` puede ser una ocurrencia de un evento recurrente: se edita el registro base y se ofrecen acciones por fecha.
    const existingEvent = shown ? baseOf(shown) : null;
    const occurrence = shown?.occurrence?.recurring ? shown.occurrence : null;
    const existing = Boolean(existingEvent);
    const ctx = store.context();
    categoryList = ctx.categories;
    const last = store.state.ui.lastCategoryId;
    const defaultCategory = categoryList.some((c) => c.id === last) ? last : categoryList[0]?.id ?? null;
    draft = {
      id: existingEvent?.id ?? newId('e'),
      existing,
      occurrence,
      stamp: existingEvent?.updatedAt,
      checklist: (existingEvent?.checklist ?? []).map((i) => ({ ...i })),
    };
    byId('event-title').textContent = existing ? 'Evento' : 'Nuevo evento';
    categories.render(categoryItems(categoryList), existingEvent?.categoryId ?? preset.categoryId ?? defaultCategory);
    subjects.render(subjectItems(existingEvent?.subjectId), existingEvent?.subjectId ?? null);
    field(form, 'title').value = existingEvent?.title ?? '';
    const isUndated = existing ? existingEvent.date === null : preset.date === null;
    undated.set(isUndated);
    field(form, 'date').value = existingEvent?.date ?? (isUndated ? '' : preset.date ?? now().date);
    field(form, 'endDate').value = existingEvent?.endDate ?? '';
    repeat.set(existingEvent?.repeat?.freq ?? 'none');
    field(form, 'repeatEvery').value = existingEvent?.repeat?.every ?? 1;
    field(form, 'repeatUntil').value = existingEvent?.repeat?.until ?? '';
    field(form, 'occMove').value = '';
    setVisible(role(form, 'occurrence'), Boolean(occurrence));
    time.set(existingEvent?.time ?? '');
    syncEnd();
    syncRepeat();
    syncUndated();
    field(form, 'endTime').value = existingEvent?.endTime ?? '';
    syncUndated();
    field(form, 'place').value = existingEvent?.place ?? '';
    field(form, 'notes').value = existingEvent?.notes ?? '';
    field(form, 'weight').value = existingEvent?.weight ? formatNumber(existingEvent.weight) : '';
    field(form, 'grade').value = existingEvent?.grade != null ? formatNumber(existingEvent.grade) : '';
    status.set(existingEvent?.status ?? 'pending');
    newItem.value = '';
    renderChecklist();
    syncGraded();
    more.set(false);
    showFormErrors(sheet, form, 'event', []);
    setVisible(role(sheet, 'delete'), existing);
    setVisible(role(sheet, 'duplicate'), existing);
    setVisible(role(sheet, 'add-calendar'), existing && existingEvent.date !== null);
    setVisible(role(sheet, 'save-template'), existing);
    openSheet('sheet-event', { trigger });
    categories.reveal();
  }
  reopen = (record) => open(record, null);
  return open;
}

// =====================================================================
// ASIGNATURA
// =====================================================================

export function initSubjectForm() {
  const sheet = byId('sheet-subject');
  const form = byId('form-subject');
  watchInvalid(form);
  const color = bindChoice(form, 'color');
  const term = bindChoice(form, 'term');
  const more = bindMore(form);
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const blocks = store.state.blocks.filter((b) => b.subjectId === draft.id).length;
    const events = store.state.events.filter((m) => m.subjectId === draft.id).length;
    const ok = await confirmDialog({
      title: 'Eliminar asignatura',
      message: '¿Eliminar la asignatura y lo que depende de ella?',
      details: [`${blocks} clases`, `${events} eventos`],
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await removeUndoable(sheet, 'sheet-subject', () => store.deleteSubject(draft.id), 'Asignatura eliminada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const subject = normalizeSubject({
      id: draft.id,
      name: field(form, 'name').value,
      code: field(form, 'code').value,
      color: color.get(),
      teacher: field(form, 'teacher').value,
      notes: field(form, 'notes').value,
      term: term.get(),
    });
    const errors = validateSubject(subject);
    showFormErrors(sheet, form, 'subject', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.subjects.find((r) => r.id === draft.id))) return;
    await save(sheet, 'sheet-subject', () => store.saveSubject(subject));
  });

  return function open(subject, trigger) {
    const existing = Boolean(subject);
    // Color sugerido: el primero libre.
    const used = new Set(store.state.subjects.map((s) => s.color));
    const free = [1, 2, 3, 4, 5, 6, 7, 8].find((c) => !used.has(c)) ?? 1;
    draft = { id: subject?.id ?? newId('s'), existing, stamp: subject?.updatedAt };
    byId('subject-title').textContent = existing ? 'Asignatura' : 'Nueva asignatura';
    field(form, 'name').value = subject?.name ?? '';
    field(form, 'code').value = subject?.code ?? '';
    field(form, 'teacher').value = subject?.teacher ?? '';
    field(form, 'notes').value = subject?.notes ?? '';
    color.set(String(subject?.color ?? free));
    term.set(subject?.term ?? store.state.prefs.activeTerm);
    more.set(false);
    showFormErrors(sheet, form, 'subject', []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-subject', { trigger });
  };
}

// =====================================================================
// CLASE (bloque de horario)
// =====================================================================

export function initBlockForm() {
  const sheet = byId('sheet-block');
  const form = byId('form-block');
  watchInvalid(form);
  const subjects = chipList(byId('blk-subjects'));
  const weekday = bindChoice(form, 'weekday');
  const type = bindChoice(form, 'type');
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    await removeUndoable(sheet, 'sheet-block', () => store.deleteBlock(draft.id), 'Clase eliminada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const block = normalizeBlock({
      id: draft.id,
      subjectId: subjects.get(),
      weekday: weekday.get(),
      start: field(form, 'start').value,
      end: field(form, 'end').value,
      room: field(form, 'room').value,
      type: type.get(),
    });
    const errors = validateBlock(block);
    showFormErrors(sheet, form, 'block', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.blocks.find((r) => r.id === draft.id))) return;
    await save(sheet, 'sheet-block', () => store.saveBlock(block));
  });

  return function open(block, trigger, defaults = {}) {
    const existing = Boolean(block);
    const items = subjectItems(block?.subjectId);
    if (!items.length) {
      showToast('Crea una asignatura.', { kind: 'error' });
      return;
    }
    draft = { id: block?.id ?? newId('b'), existing, stamp: block?.updatedAt };
    byId('block-title').textContent = existing ? 'Clase' : 'Nueva clase';
    subjects.render(items, block?.subjectId ?? items[0].value);
    weekday.set(String(block?.weekday ?? defaults.weekday ?? isoWeekday(now().date)));
    field(form, 'start').value = block?.start ?? '09:00';
    field(form, 'end').value = block?.end ?? '11:00';
    field(form, 'room').value = block?.room ?? '';
    type.set(block?.type ?? 'theory');
    showFormErrors(sheet, form, 'block', []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-block', { trigger });
    subjects.reveal();
  };
}

// =====================================================================
// ACTIVIDAD RECURRENTE
// =====================================================================

export function initActivityForm() {
  const sheet = byId('sheet-activity');
  const form = byId('form-activity');
  watchInvalid(form);
  const categories = chipList(byId('act-categories'));
  const days = bindMulti(form, 'weekdays');
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    await removeUndoable(sheet, 'sheet-activity', () => store.deleteActivity(draft.id), 'Actividad eliminada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const activity = normalizeActivity({
      id: draft.id,
      title: field(form, 'title').value,
      categoryId: categories.get(),
      weekdays: days.get(),
      start: field(form, 'start').value,
      end: field(form, 'end').value,
      room: field(form, 'room').value,
    });
    const errors = validateActivity(activity);
    showFormErrors(sheet, form, 'activity', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.activities.find((r) => r.id === draft.id))) return;
    await save(sheet, 'sheet-activity', () => store.saveActivity(activity));
  });

  return function open(activity, trigger, defaults = {}) {
    const existing = Boolean(activity);
    const ctx = store.context();
    const last = store.state.ui.lastCategoryId;
    const fallback = ctx.categories.some((c) => c.id === last) ? last : ctx.categories[0]?.id ?? null;
    draft = { id: activity?.id ?? newId('a'), existing, stamp: activity?.updatedAt };
    byId('activity-title').textContent = existing ? 'Actividad' : 'Nueva actividad';
    categories.render(categoryItems(ctx.categories), activity?.categoryId ?? fallback);
    days.set(activity?.weekdays ?? [defaults.weekday ?? isoWeekday(now().date)]);
    field(form, 'title').value = activity?.title ?? '';
    field(form, 'start').value = activity?.start ?? '18:00';
    field(form, 'end').value = activity?.end ?? '19:00';
    field(form, 'room').value = activity?.room ?? '';
    showFormErrors(sheet, form, 'activity', []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-activity', { trigger });
    categories.reveal();
  };
}

// =====================================================================
// EXCEPCIÓN POR FECHA
// =====================================================================

export function initExceptionForm() {
  const sheet = byId('sheet-exception');
  const form = byId('form-exception');
  watchInvalid(form);
  const targets = chipList(byId('exc-targets'));
  let draft = null;

  const kind = bindChoice(form, 'kind', { onChange: syncKind });

  function syncKind() {
    const k = kind.get();
    setVisible(role(form, 'target-field'), k === 'cancel' || k === 'move');
    setVisible(role(form, 'move-fields'), k === 'move');
    setVisible(role(form, 'label-field'), k === 'holiday');
  }

  /** Clases y actividades de ese día de la semana (más la ya elegida, aunque sea de otro día). */
  function fillTargets(selected) {
    const date = field(form, 'date').value;
    const ctx = store.context();
    const weekday = date ? isoWeekday(date) : 0;
    const items = [
      ...ctx.blocks
        .filter((b) => b.weekday === weekday || `block:${b.id}` === selected)
        .map((b) => ({
          sort: b.start,
          value: `block:${b.id}`,
          label: `${b.start} ${ctx.subjectsById.get(b.subjectId)?.code ?? '?'} ${CLASS_TYPE_LABELS[b.type]}`,
          subject: ctx.subjectsById.get(b.subjectId)?.color,
        })),
      ...ctx.activities
        .filter((a) => a.weekdays.includes(weekday) || `activity:${a.id}` === selected)
        .map((a) => {
          const category = categoryOf(ctx.categoriesById, a.categoryId);
          return { sort: a.start, value: `activity:${a.id}`, label: `${a.start} ${a.title}`, icon: category.icon, cat: category.color };
        }),
    ].sort((a, b) => a.sort.localeCompare(b.sort));
    targets.render(items, selected ?? items[0]?.value ?? null);
  }

  field(form, 'date').addEventListener('change', () => fillTargets(null));

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    await removeUndoable(sheet, 'sheet-exception', () => store.deleteException(draft.id), 'Excepción eliminada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const target = targets.get() ?? '';
    const exception = normalizeException({
      id: draft.id,
      date: field(form, 'date').value,
      kind: kind.get(),
      blockId: target.startsWith('block:') ? target.slice(6) : null,
      activityId: target.startsWith('activity:') ? target.slice(9) : null,
      room: field(form, 'room').value,
      start: field(form, 'start').value,
      end: field(form, 'end').value,
      label: field(form, 'label').value,
    });
    const errors = validateException(exception);
    if ((exception.kind === 'cancel' || exception.kind === 'move') && !target) errors.push('Nada ese día.');
    showFormErrors(sheet, form, 'exception', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.exceptions.find((r) => r.id === draft.id))) return;
    // Una sola excepción por clase/actividad y día: si ya hay una, se abre para editarla en vez de crear otra.
    const duplicate = findDuplicateException(store.state.exceptions, exception);
    if (duplicate) {
      closeSheet('sheet-exception');
      open(duplicate, draft.trigger);
      showToast('Ya existía: se abre para editarla.');
      return;
    }
    await save(sheet, 'sheet-exception', () => store.saveException(exception));
  });

  /** exception: existente o null. preset: {date, blockId, activityId, kind} al crear desde un día concreto. */
  function open(exception, trigger, preset = {}) {
    const existing = Boolean(exception);
    const source = exception ?? preset;
    draft = { id: exception?.id ?? newId('x'), existing, trigger, stamp: exception?.updatedAt };
    byId('exception-title').textContent = existing ? 'Excepción' : 'Nueva excepción';
    kind.set(source.kind ?? 'cancel');
    field(form, 'date').value = source.date ?? now().date;
    const selected = source.blockId ? `block:${source.blockId}` : source.activityId ? `activity:${source.activityId}` : null;
    fillTargets(selected);
    field(form, 'room').value = exception?.room ?? '';
    field(form, 'start').value = exception?.start ?? '';
    field(form, 'end').value = exception?.end ?? '';
    field(form, 'label').value = exception?.label ?? '';
    syncKind();
    showFormErrors(sheet, form, 'exception', []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-exception', { trigger });
    targets.reveal();
  }
  return open;
}

// =====================================================================
// CATEGORÍA
// =====================================================================

/** Pregunta a qué categoría mover lo que usa la que se va a borrar. Resuelve el id destino o null (cancelar). */
function askReassign({ from, usage, others, trigger }) {
  const sheet = byId('sheet-reassign');
  const chips = chipList(byId('reassign-categories'));
  const parts = [];
  if (usage.events) parts.push(`${usage.events} ${usage.events === 1 ? 'evento' : 'eventos'}`);
  if (usage.activities) parts.push(`${usage.activities} ${usage.activities === 1 ? 'actividad' : 'actividades'}`);
  role(sheet, 'message').textContent = `«${from.name}»: ${parts.join(' y ')}.`;
  chips.render(categoryItems(others), others[0]?.id ?? null);
  const confirm = role(sheet, 'confirm');
  confirm.disabled = others.length === 0;

  return new Promise((resolve) => {
    let result = null;
    const onConfirm = () => {
      result = chips.get();
      closeSheet('sheet-reassign');
    };
    const onCancel = () => closeSheet('sheet-reassign');
    confirm.addEventListener('click', onConfirm, { once: true });
    role(sheet, 'cancel').addEventListener('click', onCancel, { once: true });
    openSheet('sheet-reassign', {
      trigger,
      onClose: () => {
        confirm.removeEventListener('click', onConfirm);
        role(sheet, 'cancel').removeEventListener('click', onCancel);
        resolve(result);
      },
    });
  });
}

export function initCategoryForm() {
  const sheet = byId('sheet-category');
  const form = byId('form-category');
  watchInvalid(form);
  const colors = chipList(byId('cat-colors'));
  const icons = chipList(byId('cat-icons'));
  const emphasis = bindChoice(form, 'emphasis');
  const graded = bindSwitch(role(form, 'graded-switch'));
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async (event) => {
    if (!draft?.existing) return;
    const ctx = store.context();
    const category = store.state.categories.find((c) => c.id === draft.id);
    if (!category) return;
    const usage = categoryUsage(draft.id, { events: store.state.events, activities: store.state.activities });
    let target = null;
    if (usage.total > 0) {
      const others = ctx.categories.filter((c) => c.id !== draft.id);
      target = await askReassign({ from: category, usage, others, trigger: event.currentTarget });
      if (!target) return;
    }
    await removeUndoable(sheet, 'sheet-category', () => store.deleteCategory(draft.id, target), 'Categoría eliminada.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const record = normalizeCategory({
      id: draft.id,
      name: field(form, 'name').value,
      icon: icons.get(),
      color: colors.get(),
      emphasis: emphasis.get(),
      graded: graded.get(),
      order: draft.order,
    });
    const errors = validateCategory(record);
    showFormErrors(sheet, form, 'category', errors);
    if (errors.length) return;
    if (staleCheck(sheet, draft, store.state.categories.find((r) => r.id === draft.id))) return;
    await save(sheet, 'sheet-category', () => store.saveCategory(record));
  });

  return function open(category, trigger) {
    const existing = Boolean(category);
    const used = new Set(store.state.categories.map((c) => c.color));
    const freeColor = CATEGORY_COLORS.find((c) => !used.has(c)) ?? 1;
    draft = {
      id: category?.id ?? newId('cat'),
      existing,
      stamp: category?.updatedAt,
      order: category?.order ?? nextCategoryOrder(store.state.categories),
    };
    byId('category-title').textContent = existing ? 'Categoría' : 'Nueva categoría';
    field(form, 'name').value = category?.name ?? '';
    colors.render(
      CATEGORY_COLORS.map((c) => ({ value: c, cat: c, swatch: true, ariaLabel: `Color ${c}` })),
      category?.color ?? freeColor,
    );
    icons.render(
      CATEGORY_ICONS.map((name) => ({ value: name, icon: name, ariaLabel: CATEGORY_ICON_LABELS[name] })),
      category?.icon ?? 'cat-otro',
    );
    emphasis.set(category?.emphasis ?? 'normal');
    graded.set(category?.graded ?? false);
    showFormErrors(sheet, form, 'category', []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-category', { trigger });
    colors.reveal();
    icons.reveal();
  };
}
