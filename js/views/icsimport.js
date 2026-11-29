// Importar un .ics: lee el archivo (solo texto), enseña la vista previa con recuentos y el mapeo de categorías y, al confirmar,
// crea los eventos. La lógica está en lib/icsparse.js y lib/icsimport.js; aquí solo el sheet.

import { ICS_MAX_BYTES } from '../lib/constants.js';
import { planImport } from '../lib/icsimport.js';
import { parseICS } from '../lib/icsparse.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVisible } from '../ui/dom.js';
import { attempt } from '../ui/guard.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

const COUNT_ROWS = [
  ['events', 'Eventos', (c) => c.toImport],
  ['duplicates', 'Ya existen', (c) => c.duplicates],
  ['cancelled', 'Canceladas', (c) => c.cancelled],
  ['invalid', 'No válidas', (c) => c.invalid],
  ['recurring', 'Repetidos', (c) => c.recurring],
  ['multi', 'Varios días', (c) => c.multiDay],
  ['allday', 'Todo el día', (c) => c.allDay],
  ['exceptions', 'Excepciones', (c) => c.exceptions],
  ['converted', 'Con hora cambiada', (c) => c.converted],
  ['truncated', 'Textos recortados', (c) => c.truncated],
  ['expanded', 'Expandidos', (c) => c.expanded],
  ['unsupported', 'Sin repetir', (c) => c.unsupportedRepeat],
];

export function initIcsImport() {
  const sheet = byId('sheet-ics');
  const confirmButton = role(sheet, 'confirm');
  let parsed = null;
  let overrides = {};
  let plan = null;

  const categories = () => store.context().categories;

  function render() {
    plan = planImport(parsed, { existingEvents: store.state.events, categories: categories(), categoryOverrides: overrides });
    setData(sheet, { result: plan.counts.toImport ? 'ready' : 'empty' });
    const name = role(sheet, 'ics-name');
    name.textContent = parsed.calendarName;
    name.hidden = !parsed.calendarName;

    role(sheet, 'ics-counts').replaceChildren(
      ...COUNT_ROWS.filter(([kind, , value]) => kind === 'events' || value(plan.counts) > 0).map(([kind, label, value]) => {
        const row = clone('tpl-ics-count');
        setData(row, { kind });
        setText(row, 'label', label);
        setText(row, 'value', String(value(plan.counts)));
        return row;
      }),
    );

    setVisible(role(sheet, 'ics-mapping-field'), plan.items.length > 0 || plan.duplicates > 0);
    role(sheet, 'ics-mapping').replaceChildren(
      ...plan.mapping.map((entry) => {
        const row = clone('tpl-ics-map');
        setData(row, { matched: entry.matched ? 'yes' : 'no' });
        setText(row, 'name', entry.name || 'Sin categoría');
        setText(row, 'count', String(entry.count));
        const select = role(row, 'target');
        select.replaceChildren(
          ...categories().map((c) => {
            const option = document.createElement('option');
            option.value = c.id;
            option.textContent = c.name;
            return option;
          }),
        );
        select.value = entry.target;
        select.addEventListener('change', () => {
          overrides = { ...overrides, [entry.name]: select.value };
          render();
        });
        return row;
      }),
    );

    const invalid = role(sheet, 'ics-invalid');
    invalid.replaceChildren(
      ...plan.invalid.slice(0, 5).map((item) => {
        const li = document.createElement('li');
        li.textContent = `${item.title}: ${item.reason}`;
        return li;
      }),
    );
    invalid.hidden = plan.invalid.length === 0;
    confirmButton.disabled = plan.counts.toImport === 0;
    const error = role(sheet, 'error');
    error.hidden = true;
  }

  confirmButton.addEventListener('click', async () => {
    if (!plan?.items.length) return;
    const result = await attempt(sheet, () => store.importEvents(plan.items), 'No se pudo importar.');
    if (!result.ok) return;
    closeSheet('sheet-ics');
    showToast(`${plan.items.length} importados.`, { action: { label: 'Deshacer', onClick: result.value } });
    parsed = null;
    plan = null;
  });
  role(sheet, 'cancel').addEventListener('click', () => closeSheet('sheet-ics'));

  /** Lee el archivo y abre la vista previa. */
  return async function open(file, trigger) {
    if (file.size > ICS_MAX_BYTES) {
      showToast('Archivo demasiado grande.', { kind: 'error' });
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      showToast('No se pudo leer.', { kind: 'error' });
      return;
    }
    const result = parseICS(text);
    if (!result.ok) {
      showToast(result.error, { kind: 'error' });
      return;
    }
    parsed = result;
    overrides = {};
    render();
    openSheet('sheet-ics', { trigger });
  };
}
