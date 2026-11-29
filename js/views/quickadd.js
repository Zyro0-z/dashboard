// Quick Add (+): crea un evento en pocos toques: título, categoría, fecha (atajos) y hora opcional.
// Si la categoría tiene nota, aparece además una fila opcional de asignatura.

import { sortCategories } from '../lib/categories.js';
import { sortTemplates } from '../lib/templates.js';
import { now } from '../lib/clock.js';
import { addDays, nextWeekday } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { normalizeEvent, validateEvent } from '../lib/model.js';
import * as store from '../state/store.js';
import { bindChoice, bindTimeSwitch, chipList } from '../ui/chips.js';
import { byId, role, setVisible } from '../ui/dom.js';
import { attempt, showFormErrors, watchInvalid } from '../ui/guard.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

function shortcutDate(value) {
  const today = now().date;
  if (value === 'today') return today;
  if (value === 'next-monday') return nextWeekday(today, 1);
  if (value === 'week') return addDays(today, 7);
  return addDays(today, 1); // 'tomorrow'
}

export function initQuickAdd() {
  const sheet = byId('sheet-quickadd');
  const form = byId('form-quickadd');
  const field = (name) => form.elements.namedItem(name);
  watchInvalid(form);
  const showError = (messages) => showFormErrors(sheet, form, 'quickadd', messages);

  const time = bindTimeSwitch(form, 'time');
  const subjects = chipList(byId('qa-subjects'), { allowEmpty: true });
  let templates = [];
  const templateChips = chipList(byId('qa-templates'), { allowEmpty: true, onChange: applyTemplate });
  const chosenTemplate = () => templates.find((t) => t.id === templateChips.get()) ?? null;

  /** Al elegir una plantilla se rellenan título, categoría y hora; el lugar y la hora de fin viajan con ella al guardar. */
  function applyTemplate() {
    const template = chosenTemplate();
    if (!template) return;
    field('title').value = template.title;
    if (categories.some((c) => c.id === template.categoryId)) categoryChips.set(template.categoryId);
    time.set(template.time ?? '');
    syncSubjectRow();
  }
  let categories = [];
  const categoryChips = chipList(byId('qa-categories'), { onChange: syncSubjectRow });

  function syncSubjectRow() {
    const category = categories.find((c) => c.id === categoryChips.get());
    const termSubjects = store.context().termSubjects;
    setVisible(role(form, 'subject-field'), Boolean(category?.graded) && termSubjects.length > 0);
  }

  const dateInput = field('date');
  const shortcut = bindChoice(form, 'shortcut', {
    onChange: (value) => {
      setVisible(role(form, 'time-row'), value !== 'none');
      if (value === 'none') {
        dateInput.hidden = true;
        dateInput.value = '';
        time.set('');
        return;
      }
      if (value === 'other') {
        dateInput.hidden = false;
        dateInput.focus({ preventScroll: true });
        try {
          dateInput.showPicker?.();
        } catch {
          /* showPicker exige un gesto reciente y no existe en todos los navegadores: el campo ya es visible */
        }
        return;
      }
      dateInput.hidden = true;
      dateInput.value = shortcutDate(value);
    },
  });
  dateInput.addEventListener('change', () => shortcut.set('other'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const category = categories.find((c) => c.id === categoryChips.get());
    const subjectId = category?.graded ? subjects.get() : null;
    const template = chosenTemplate();
    const record = normalizeEvent({
      id: newId('e'),
      title: field('title').value,
      categoryId: categoryChips.get(),
      date: shortcut.get() === 'none' ? null : dateInput.value,
      time: time.get(),
      endTime: template && template.time === time.get() ? template.endTime : '',
      place: template?.place ?? '',
      notes: '',
      status: 'pending',
      subjectId,
      weight: 0,
      grade: null,
      checklist: [],
    });
    const errors = validateEvent(record);
    showError(errors);
    if (errors.length) return;
    store.setUi({ lastCategoryId: record.categoryId });
    const saved = await attempt(sheet, () => store.saveEvent(record));
    if (!saved.ok) return;
    closeSheet('sheet-quickadd');
    showToast('Evento creado.');
  });

  /** `date`: deja el evento en esa fecha; `undated`: lo deja en la bandeja (sin fecha). */
  function open(trigger, { date = null, undated = false } = {}) {
    const ctx = store.context();
    categories = sortCategories(ctx.categories);
    const last = store.state.ui.lastCategoryId;
    const selected = categories.some((c) => c.id === last) ? last : categories[0]?.id ?? null;
    categoryChips.render(categories.map((c) => ({ value: c.id, label: c.name, icon: c.icon, cat: c.color })), selected);
    subjects.render(ctx.termSubjects.map((s) => ({ value: s.id, label: s.code, subject: s.color })), null);
    syncSubjectRow();
    templates = sortTemplates(store.state.templates);
    templateChips.render(templates.map((t) => ({ value: t.id, label: t.title })), null);
    setVisible(role(form, 'template-field'), templates.length > 0);
    setVisible(role(form, 'time-row'), !undated);
    if (undated) {
      shortcut.set('none');
      dateInput.hidden = true;
      dateInput.value = '';
    } else if (date) {
      shortcut.set('other');
      dateInput.hidden = false;
      dateInput.value = date;
    } else {
      shortcut.set('tomorrow');
      dateInput.hidden = true;
      dateInput.value = shortcutDate('tomorrow');
    }
    field('title').value = '';
    time.set('');
    showError(categories.length ? [] : ['Crea una categoría.']);
    openSheet('sheet-quickadd', { trigger });
    categoryChips.reveal();
  }

  byId('fab-add').addEventListener('click', (event) => open(event.currentTarget));
  return open;
}
