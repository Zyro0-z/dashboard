// Formularios en sheets: evento, asignatura, clase, actividad, excepción y categoría.
// Los controles se leen por su atributo `name`; el resto de elementos, por id o data-role.
// Cada sheet tiene cabecera, cuerpo (el <form>) y pie (errores + acciones, siempre visible).

import { categoryOf, categoryUsage, nextCategoryOrder, sortCategories } from '../lib/categories.js';
import {
  CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_ICON_LABELS, CLASS_TYPE_LABELS,
} from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { isoWeekday } from '../lib/dates.js';
import { formatNumber, parseDecimal } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import {
  normalizeActivity, normalizeBlock, normalizeCategory, normalizeEvent, normalizeException, normalizeSubject,
  validateActivity, validateBlock, validateCategory, validateEvent, validateException, validateSubject,
} from '../lib/model.js';
import * as store from '../state/store.js';
import {
  bindChoice, bindMore, bindMulti, bindSwitch, bindTimeSwitch, chipList,
} from '../ui/chips.js';
import { byId, clone, role, setData, setVisible } from '../ui/dom.js';
import { closeSheet, confirmDialog, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

function showError(sheet, messages) {
  const el = role(sheet, 'error');
  el.textContent = [...new Set(messages)].join(' ');
  el.hidden = messages.length === 0;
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
  const status = bindChoice(form, 'status');
  const more = bindMore(form);
  const time = bindTimeSwitch(form, 'time', { onChange: syncEnd });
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
    const ok = await confirmDialog({
      title: 'Eliminar evento',
      message: '¿Eliminar este evento? No se puede deshacer.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteEvent(draft.id);
    closeSheet('sheet-event');
    showToast('Evento eliminado.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const weightText = field(form, 'weight').value;
    const gradeText = field(form, 'grade').value;
    const record = normalizeEvent({
      id: draft.id,
      title: field(form, 'title').value,
      categoryId: categories.get(),
      date: field(form, 'date').value,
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
    showError(sheet, errors);
    if (errors.length) return;
    store.setUi({ lastCategoryId: record.categoryId });
    await store.saveEvent(record);
    closeSheet('sheet-event');
    showToast('Guardado.');
  });

  /** event: existente o null. preset: {date, categoryId} al crear. */
  return function open(existingEvent, trigger, preset = {}) {
    const existing = Boolean(existingEvent);
    const ctx = store.context();
    categoryList = ctx.categories;
    const last = store.state.ui.lastCategoryId;
    const defaultCategory = categoryList.some((c) => c.id === last) ? last : categoryList[0]?.id ?? null;
    draft = {
      id: existingEvent?.id ?? newId('e'),
      existing,
      checklist: (existingEvent?.checklist ?? []).map((i) => ({ ...i })),
    };
    byId('event-title').textContent = existing ? 'Evento' : 'Nuevo evento';
    categories.render(categoryItems(categoryList), existingEvent?.categoryId ?? preset.categoryId ?? defaultCategory);
    subjects.render(subjectItems(existingEvent?.subjectId), existingEvent?.subjectId ?? null);
    field(form, 'title').value = existingEvent?.title ?? '';
    field(form, 'date').value = existingEvent?.date ?? preset.date ?? now().date;
    time.set(existingEvent?.time ?? '');
    syncEnd();
    field(form, 'endTime').value = existingEvent?.endTime ?? '';
    field(form, 'place').value = existingEvent?.place ?? '';
    field(form, 'notes').value = existingEvent?.notes ?? '';
    field(form, 'weight').value = existingEvent?.weight ? formatNumber(existingEvent.weight) : '';
    field(form, 'grade').value = existingEvent?.grade != null ? formatNumber(existingEvent.grade) : '';
    status.set(existingEvent?.status ?? 'pending');
    newItem.value = '';
    renderChecklist();
    syncGraded();
    more.set(false);
    showError(sheet, []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-event', { trigger });
    categories.reveal();
  };
}

// =====================================================================
// ASIGNATURA
// =====================================================================

export function initSubjectForm() {
  const sheet = byId('sheet-subject');
  const form = byId('form-subject');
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
    await store.deleteSubject(draft.id);
    closeSheet('sheet-subject');
    showToast('Asignatura eliminada.');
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
    showError(sheet, errors);
    if (errors.length) return;
    await store.saveSubject(subject);
    closeSheet('sheet-subject');
    showToast('Guardado.');
  });

  return function open(subject, trigger) {
    const existing = Boolean(subject);
    // Color sugerido: el primero libre.
    const used = new Set(store.state.subjects.map((s) => s.color));
    const free = [1, 2, 3, 4, 5, 6, 7, 8].find((c) => !used.has(c)) ?? 1;
    draft = { id: subject?.id ?? newId('s'), existing };
    byId('subject-title').textContent = existing ? 'Asignatura' : 'Nueva asignatura';
    field(form, 'name').value = subject?.name ?? '';
    field(form, 'code').value = subject?.code ?? '';
    field(form, 'teacher').value = subject?.teacher ?? '';
    field(form, 'notes').value = subject?.notes ?? '';
    color.set(String(subject?.color ?? free));
    term.set(subject?.term ?? store.state.prefs.activeTerm);
    more.set(false);
    showError(sheet, []);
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
  const subjects = chipList(byId('blk-subjects'));
  const weekday = bindChoice(form, 'weekday');
  const type = bindChoice(form, 'type');
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const ok = await confirmDialog({
      title: 'Eliminar clase',
      message: '¿Eliminar la clase y sus excepciones?',
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteBlock(draft.id);
    closeSheet('sheet-block');
    showToast('Clase eliminada.');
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
    showError(sheet, errors);
    if (errors.length) return;
    await store.saveBlock(block);
    closeSheet('sheet-block');
    showToast('Guardado.');
  });

  return function open(block, trigger, defaults = {}) {
    const existing = Boolean(block);
    const items = subjectItems(block?.subjectId);
    if (!items.length) {
      showToast('Crea una asignatura.', { kind: 'error' });
      return;
    }
    draft = { id: block?.id ?? newId('b'), existing };
    byId('block-title').textContent = existing ? 'Clase' : 'Nueva clase';
    subjects.render(items, block?.subjectId ?? items[0].value);
    weekday.set(String(block?.weekday ?? defaults.weekday ?? isoWeekday(now().date)));
    field(form, 'start').value = block?.start ?? '09:00';
    field(form, 'end').value = block?.end ?? '11:00';
    field(form, 'room').value = block?.room ?? '';
    type.set(block?.type ?? 'theory');
    showError(sheet, []);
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
  const categories = chipList(byId('act-categories'));
  const days = bindMulti(form, 'weekdays');
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const ok = await confirmDialog({
      title: 'Eliminar actividad',
      message: '¿Eliminar la actividad y sus excepciones?',
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteActivity(draft.id);
    closeSheet('sheet-activity');
    showToast('Actividad eliminada.');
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
    showError(sheet, errors);
    if (errors.length) return;
    await store.saveActivity(activity);
    closeSheet('sheet-activity');
    showToast('Guardado.');
  });

  return function open(activity, trigger, defaults = {}) {
    const existing = Boolean(activity);
    const ctx = store.context();
    const last = store.state.ui.lastCategoryId;
    const fallback = ctx.categories.some((c) => c.id === last) ? last : ctx.categories[0]?.id ?? null;
    draft = { id: activity?.id ?? newId('a'), existing };
    byId('activity-title').textContent = existing ? 'Actividad' : 'Nueva actividad';
    categories.render(categoryItems(ctx.categories), activity?.categoryId ?? fallback);
    days.set(activity?.weekdays ?? [defaults.weekday ?? isoWeekday(now().date)]);
    field(form, 'title').value = activity?.title ?? '';
    field(form, 'start').value = activity?.start ?? '18:00';
    field(form, 'end').value = activity?.end ?? '19:00';
    field(form, 'room').value = activity?.room ?? '';
    showError(sheet, []);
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
    const ok = await confirmDialog({
      title: 'Eliminar excepción',
      message: '¿Eliminar la excepción? Vuelve el horario normal.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteException(draft.id);
    closeSheet('sheet-exception');
    showToast('Excepción eliminada.');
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
    showError(sheet, errors);
    if (errors.length) return;
    await store.saveException(exception);
    closeSheet('sheet-exception');
    showToast('Guardado.');
  });

  /** exception: existente o null. preset: {date, blockId, activityId, kind} al crear desde un día concreto. */
  return function open(exception, trigger, preset = {}) {
    const existing = Boolean(exception);
    const source = exception ?? preset;
    draft = { id: exception?.id ?? newId('x'), existing };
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
    showError(sheet, []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-exception', { trigger });
    targets.reveal();
  };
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
    if (usage.total === 0) {
      const ok = await confirmDialog({
        title: 'Eliminar categoría',
        message: `¿Eliminar «${category.name}»?`,
        confirmLabel: 'Eliminar',
        variant: 'danger',
      });
      if (!ok) return;
      await store.deleteCategory(draft.id);
    } else {
      const others = ctx.categories.filter((c) => c.id !== draft.id);
      const target = await askReassign({ from: category, usage, others, trigger: event.currentTarget });
      if (!target) return;
      await store.deleteCategory(draft.id, target);
    }
    closeSheet('sheet-category');
    showToast('Categoría eliminada.');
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
    showError(sheet, errors);
    if (errors.length) return;
    await store.saveCategory(record);
    closeSheet('sheet-category');
    showToast('Guardado.');
  });

  return function open(category, trigger) {
    const existing = Boolean(category);
    const used = new Set(store.state.categories.map((c) => c.color));
    const freeColor = CATEGORY_COLORS.find((c) => !used.has(c)) ?? 1;
    draft = {
      id: category?.id ?? newId('cat'),
      existing,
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
    showError(sheet, []);
    setVisible(role(sheet, 'delete'), existing);
    openSheet('sheet-category', { trigger });
    colors.reveal();
    icons.reveal();
  };
}
