// Periodos de exámenes (Ajustes → Exámenes): lista y formulario. Se ven en Hoy y en el calendario.

import { TERMS, TERM_LABELS } from '../lib/constants.js';
import { formatShortDate } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { normalizeExamPeriod, validateExamPeriod } from '../lib/model.js';
import { periodState, sortPeriods } from '../lib/periods.js';
import { now } from '../lib/clock.js';
import * as store from '../state/store.js';
import { chipList } from '../ui/chips.js';
import { byId, clone, role, setData, setText, setVisible } from '../ui/dom.js';
import { attempt, showFormErrors, watchInvalid } from '../ui/guard.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

const field = (form, name) => form.elements.namedItem(name);
let openPeriod = () => {};

export function initPeriodForm() {
  const sheet = byId('sheet-period');
  const form = byId('form-period');
  watchInvalid(form);
  const terms = chipList(byId('per-terms'));
  let draft = null;

  role(sheet, 'delete').addEventListener('click', async () => {
    if (!draft?.existing) return;
    const result = await attempt(sheet, () => store.deletePeriod(draft.id), 'No se pudo eliminar.');
    if (!result.ok) return;
    closeSheet('sheet-period');
    showToast('Eliminado.', { action: { label: 'Deshacer', onClick: result.value } });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const record = normalizeExamPeriod({
      id: draft.id, term: terms.get(), name: field(form, 'name').value, start: field(form, 'start').value, end: field(form, 'end').value,
    });
    const errors = validateExamPeriod(record);
    showFormErrors(sheet, form, 'period', errors);
    if (errors.length) return;
    const result = await attempt(sheet, () => store.savePeriod(record));
    if (!result.ok) return;
    closeSheet('sheet-period');
    showToast('Guardado.');
  });

  openPeriod = (existing, trigger) => {
    draft = { id: existing?.id ?? newId('p'), existing: Boolean(existing) };
    terms.render(TERMS.map((t) => ({ value: t, label: TERM_LABELS[t] })), existing?.term ?? store.state.prefs.activeTerm);
    field(form, 'name').value = existing?.name ?? '';
    field(form, 'start').value = existing?.start ?? now().date;
    field(form, 'end').value = existing?.end ?? '';
    showFormErrors(sheet, form, 'period', []);
    setVisible(role(sheet, 'delete'), Boolean(existing));
    openSheet('sheet-period', { trigger });
  };
  byId('btn-add-period').addEventListener('click', (e) => openPeriod(null, e.currentTarget));
  return openPeriod;
}

export function renderPeriods() {
  const today = now().date;
  const list = sortPeriods(store.state.examPeriods);
  byId('periods-list').replaceChildren(
    ...list.map((p) => {
      const row = clone('tpl-period-row');
      setData(row, { state: periodState(p, today), term: p.term });
      setText(row, 'title', p.name || 'Exámenes');
      setText(row, 'term', TERM_LABELS[p.term] ?? p.term);
      setText(row, 'range', `${formatShortDate(p.start)} – ${formatShortDate(p.end)}`);
      role(row, 'open').addEventListener('click', (e) => openPeriod(p, e.currentTarget));
      return row;
    }),
  );
  setVisible(byId('periods-empty'), list.length === 0);
}
