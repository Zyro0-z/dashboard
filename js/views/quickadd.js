// Quick Add (+): crea un hito en <5 s con tipo, atajo de fecha, asignatura y título.

import { now } from '../lib/clock.js';
import { addDays, nextWeekday } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { normalizeMilestone, validateMilestone } from '../lib/model.js';
import * as store from '../state/store.js';
import { bindChoice } from '../ui/chips.js';
import { byId, fillSelect, role } from '../ui/dom.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

function shortcutDate(value) {
  const today = now().date;
  if (value === 'next-monday') return nextWeekday(today, 1);
  if (value === 'week') return addDays(today, 7);
  return addDays(today, 1); // 'tomorrow'
}

export function initQuickAdd() {
  const form = byId('form-quickadd');
  const field = (name) => form.elements.namedItem(name);
  const type = bindChoice(form, 'type');
  const shortcut = bindChoice(form, 'shortcut', {
    onChange: (value) => {
      field('date').value = shortcutDate(value);
    },
  });
  const errorEl = role(form, 'error');
  const showError = (text) => {
    errorEl.textContent = text;
    errorEl.hidden = !text;
  };

  field('date').addEventListener('change', () => shortcut.set(null));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const milestone = normalizeMilestone({
      id: newId('m'),
      subjectId: field('subjectId').value,
      type: type.get(),
      title: field('title').value,
      date: field('date').value,
      time: '',
      status: 'pending',
      weight: 0,
      grade: null,
      checklist: [],
    });
    const errors = validateMilestone(milestone);
    showError(errors.join(' '));
    if (errors.length) return;
    await store.saveMilestone(milestone);
    closeSheet('sheet-quickadd');
    showToast('Entrega creada.');
  });

  function open(trigger) {
    const subjects = store.context().termSubjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }));
    fillSelect(field('subjectId'), subjects);
    type.set('delivery');
    shortcut.set('tomorrow');
    field('date').value = shortcutDate('tomorrow');
    field('title').value = '';
    showError(subjects.length ? '' : 'Crea primero una asignatura en Ajustes para este cuatrimestre.');
    openSheet('sheet-quickadd', { trigger });
  }

  byId('fab-add').addEventListener('click', (event) => open(event.currentTarget));
}
