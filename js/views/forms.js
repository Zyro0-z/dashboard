// Formularios en sheets: hito, asignatura, bloque de horario y excepción.
// Los controles se leen por su atributo `name`; el resto de elementos, por data-role.

import { CLASS_TYPE_LABELS } from '../lib/constants.js';
import { isoWeekday, WEEKDAY_NAMES, capitalize } from '../lib/dates.js';
import { formatNumber, parseDecimal } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import {
  normalizeBlock, normalizeException, normalizeMilestone, normalizeSubject,
  validateBlock, validateException, validateMilestone, validateSubject,
} from '../lib/model.js';
import { now } from '../lib/clock.js';
import * as store from '../state/store.js';
import { bindChoice } from '../ui/chips.js';
import { byId, clone, fillSelect, role, setData, setVisible } from '../ui/dom.js';
import { closeSheet, confirmDialog, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

function showError(form, messages) {
  const el = role(form, 'error');
  el.textContent = messages.join(' ');
  el.hidden = messages.length === 0;
}

const field = (form, name) => form.elements.namedItem(name);

function subjectOptions(selectedId) {
  // Asignaturas del cuatrimestre activo primero; si se edita algo de otro cuatrimestre, también aparece.
  const { term } = store.context();
  const sorted = [...store.state.subjects].sort((a, b) => (a.term === term ? -1 : 0) - (b.term === term ? -1 : 0) || a.name.localeCompare(b.name));
  return sorted
    .filter((s) => s.term === term || s.id === selectedId)
    .map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }));
}

// =====================================================================
// HITO (edición)
// =====================================================================

let msDraft = null;

export function initMilestoneForm() {
  const sheet = byId('sheet-milestone');
  const form = byId('form-milestone');
  const type = bindChoice(form, 'type');
  const status = bindChoice(form, 'status');
  const list = role(form, 'checklist');
  const newItem = role(form, 'checklist-new');

  function renderChecklist() {
    list.replaceChildren(
      ...msDraft.checklist.map((item) => {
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
          msDraft.checklist = msDraft.checklist.filter((i) => i !== item);
          renderChecklist();
        });
        return row;
      }),
    );
  }

  function addItem() {
    const text = newItem.value.trim();
    if (!text) return;
    msDraft.checklist.push({ id: newId('c'), text, done: false });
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
  role(form, 'clear-time').addEventListener('click', () => {
    field(form, 'time').value = '';
  });

  role(form, 'delete').addEventListener('click', async () => {
    if (!msDraft?.existing) return;
    const ok = await confirmDialog({
      title: 'Eliminar hito',
      message: `Se eliminará «${msDraft.title || 'este hito'}». Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteMilestone(msDraft.id);
    closeSheet('sheet-milestone');
    showToast('Hito eliminado.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const milestone = normalizeMilestone({
      id: msDraft.id,
      subjectId: field(form, 'subjectId').value,
      type: type.get(),
      title: field(form, 'title').value,
      date: field(form, 'date').value,
      time: field(form, 'time').value,
      status: status.get(),
      weight: parseDecimalOrZero(field(form, 'weight').value),
      grade: parseDecimal(field(form, 'grade').value),
      checklist: msDraft.checklist,
    });
    const errors = validateMilestone(milestone);
    if (field(form, 'weight').value.trim() !== '' && parseDecimal(field(form, 'weight').value) === null) errors.push('El peso no es un número.');
    if (field(form, 'grade').value.trim() !== '' && parseDecimal(field(form, 'grade').value) === null) errors.push('La calificación no es un número.');
    showError(form, errors);
    if (errors.length) return;
    await store.saveMilestone(milestone);
    closeSheet('sheet-milestone');
    showToast('Hito guardado.');
  });

  return function open(milestone, trigger) {
    const existing = Boolean(milestone);
    const subjects = subjectOptions(milestone?.subjectId);
    msDraft = {
      id: milestone?.id ?? newId('m'),
      existing,
      title: milestone?.title ?? '',
      checklist: (milestone?.checklist ?? []).map((i) => ({ ...i })),
    };
    byId('milestone-title').textContent = existing ? 'Editar hito' : 'Nuevo hito';
    fillSelect(field(form, 'subjectId'), subjects, milestone?.subjectId ?? subjects[0]?.value);
    field(form, 'title').value = milestone?.title ?? '';
    field(form, 'date').value = milestone?.date ?? now().date;
    field(form, 'time').value = milestone?.time ?? '';
    field(form, 'weight').value = milestone ? formatNumber(milestone.weight) : '';
    field(form, 'grade').value = milestone?.grade != null ? formatNumber(milestone.grade) : '';
    type.set(milestone?.type ?? 'delivery');
    status.set(milestone?.status ?? 'pending');
    newItem.value = '';
    renderChecklist();
    showError(form, []);
    setVisible(role(form, 'delete'), existing);
    openSheet(sheet.id, { trigger });
  };
}

function parseDecimalOrZero(value) {
  return parseDecimal(value) ?? 0;
}

// =====================================================================
// ASIGNATURA
// =====================================================================

export function initSubjectForm() {
  const form = byId('form-subject');
  const color = bindChoice(form, 'color');
  const term = bindChoice(form, 'term');
  let draft = null;

  role(form, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const blocks = store.state.blocks.filter((b) => b.subjectId === draft.id).length;
    const milestones = store.state.milestones.filter((m) => m.subjectId === draft.id).length;
    const ok = await confirmDialog({
      title: 'Eliminar asignatura',
      message: 'Se eliminará la asignatura junto con todo lo que depende de ella.',
      details: [`${blocks} bloques de horario (y sus excepciones)`, `${milestones} hitos`],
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
    showError(form, errors);
    if (errors.length) return;
    await store.saveSubject(subject);
    closeSheet('sheet-subject');
    showToast('Asignatura guardada.');
  });

  return function open(subject, trigger) {
    const existing = Boolean(subject);
    // Color sugerido: el primero libre del cuatrimestre.
    const used = new Set(store.state.subjects.map((s) => s.color));
    const free = [1, 2, 3, 4, 5, 6, 7, 8].find((c) => !used.has(c)) ?? 1;
    draft = { id: subject?.id ?? newId('s'), existing };
    byId('subject-title').textContent = existing ? 'Editar asignatura' : 'Nueva asignatura';
    field(form, 'name').value = subject?.name ?? '';
    field(form, 'code').value = subject?.code ?? '';
    field(form, 'teacher').value = subject?.teacher ?? '';
    field(form, 'notes').value = subject?.notes ?? '';
    color.set(String(subject?.color ?? free));
    term.set(subject?.term ?? store.state.prefs.activeTerm);
    showError(form, []);
    setVisible(role(form, 'delete'), existing);
    openSheet('sheet-subject', { trigger });
  };
}

// =====================================================================
// BLOQUE DE HORARIO
// =====================================================================

export function initBlockForm() {
  const form = byId('form-block');
  const type = bindChoice(form, 'type');
  let draft = null;

  fillSelect(
    field(form, 'weekday'),
    WEEKDAY_NAMES.map((name, i) => ({ value: String(i + 1), label: capitalize(name) })),
  );

  role(form, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const ok = await confirmDialog({
      title: 'Eliminar bloque',
      message: 'Se eliminará el bloque del horario y sus excepciones.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    await store.deleteBlock(draft.id);
    closeSheet('sheet-block');
    showToast('Bloque eliminado.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const block = normalizeBlock({
      id: draft.id,
      subjectId: field(form, 'subjectId').value,
      weekday: field(form, 'weekday').value,
      start: field(form, 'start').value,
      end: field(form, 'end').value,
      room: field(form, 'room').value,
      type: type.get(),
    });
    const errors = validateBlock(block);
    showError(form, errors);
    if (errors.length) return;
    await store.saveBlock(block);
    closeSheet('sheet-block');
    showToast('Bloque guardado.');
  });

  return function open(block, trigger, defaults = {}) {
    const existing = Boolean(block);
    const subjects = subjectOptions(block?.subjectId);
    if (!subjects.length) {
      showToast('Crea primero una asignatura.', { kind: 'error' });
      return;
    }
    draft = { id: block?.id ?? newId('b'), existing };
    byId('block-title').textContent = existing ? 'Editar bloque' : 'Nuevo bloque';
    fillSelect(field(form, 'subjectId'), subjects, block?.subjectId ?? subjects[0].value);
    field(form, 'weekday').value = String(block?.weekday ?? defaults.weekday ?? isoWeekday(now().date));
    field(form, 'start').value = block?.start ?? '09:00';
    field(form, 'end').value = block?.end ?? '11:00';
    field(form, 'room').value = block?.room ?? '';
    type.set(block?.type ?? 'theory');
    showError(form, []);
    setVisible(role(form, 'delete'), existing);
    openSheet('sheet-block', { trigger });
  };
}

// =====================================================================
// EXCEPCIÓN POR FECHA
// =====================================================================

export function initExceptionForm() {
  const form = byId('form-exception');
  let draft = null;

  const kind = bindChoice(form, 'kind', { onChange: syncKind });

  function syncKind() {
    const k = kind.get();
    setVisible(role(form, 'block-field'), k === 'cancel' || k === 'move');
    setVisible(role(form, 'move-fields'), k === 'move');
    setVisible(role(form, 'label-field'), k === 'holiday');
  }

  function fillBlocks(selectedId) {
    const date = field(form, 'date').value;
    const ctx = store.context();
    const weekday = date ? isoWeekday(date) : 0;
    const options = ctx.blocks
      .filter((b) => b.weekday === weekday || b.id === selectedId)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((b) => {
        const subject = ctx.subjectsById.get(b.subjectId);
        return { value: b.id, label: `${b.start}–${b.end} · ${subject?.code ?? '?'} · ${CLASS_TYPE_LABELS[b.type]}` };
      });
    fillSelect(field(form, 'blockId'), options, selectedId ?? options[0]?.value);
  }

  field(form, 'date').addEventListener('change', () => fillBlocks(null));

  role(form, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const ok = await confirmDialog({
      title: 'Eliminar excepción',
      message: 'La clase volverá a aparecer según el horario recurrente.',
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
    const exception = normalizeException({
      id: draft.id,
      date: field(form, 'date').value,
      kind: kind.get(),
      blockId: field(form, 'blockId').value,
      room: field(form, 'room').value,
      start: field(form, 'start').value,
      end: field(form, 'end').value,
      label: field(form, 'label').value,
    });
    const errors = validateException(exception);
    if ((exception.kind === 'cancel' || exception.kind === 'move') && !field(form, 'blockId').value) {
      errors.push('No hay clases ese día de la semana.');
    }
    showError(form, [...new Set(errors)]);
    if (errors.length) return;
    await store.saveException(exception);
    closeSheet('sheet-exception');
    showToast('Excepción guardada.');
  });

  /** exception: existente o null. preset: {date, blockId, kind} al crear desde un día concreto. */
  return function open(exception, trigger, preset = {}) {
    const existing = Boolean(exception);
    const source = exception ?? preset;
    draft = { id: exception?.id ?? newId('x'), existing };
    byId('exception-title').textContent = existing ? 'Editar excepción' : 'Nueva excepción';
    kind.set(source.kind ?? 'cancel');
    field(form, 'date').value = source.date ?? now().date;
    fillBlocks(source.blockId ?? null);
    field(form, 'room').value = exception?.room ?? '';
    field(form, 'start').value = exception?.start ?? '';
    field(form, 'end').value = exception?.end ?? '';
    field(form, 'label').value = exception?.label ?? '';
    syncKind();
    showError(form, []);
    setVisible(role(form, 'delete'), existing);
    openSheet('sheet-exception', { trigger });
  };
}
