// «Añadir festivos»: elige año y ámbitos y crea los festivos oficiales como excepciones editables (lib/holidays.js).

import { now } from '../lib/clock.js';
import { HOLIDAY_SCOPES, holidayYears, planHolidays } from '../lib/holidays.js';
import * as store from '../state/store.js';
import { bindMulti, chipList } from '../ui/chips.js';
import { byId, role, setText } from '../ui/dom.js';
import { attempt } from '../ui/guard.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

export function initHolidays() {
  const sheet = byId('sheet-holidays');
  const confirmButton = role(sheet, 'confirm');
  const years = chipList(byId('hol-years'), { onChange: () => render() });
  const scopes = bindMulti(sheet, 'holidayScope', { onChange: () => render() });
  let plan = null;

  function render() {
    plan = planHolidays(Number(years.get()), scopes.get(), store.state.exceptions);
    setText(sheet, 'holiday-new', String(plan.toAdd.length));
    setText(sheet, 'holiday-existing', String(plan.existing));
    confirmButton.disabled = plan.toAdd.length === 0;
  }

  confirmButton.addEventListener('click', async () => {
    if (!plan?.toAdd.length) return;
    const result = await attempt(sheet, () => store.addHolidays(plan.toAdd), 'No se pudo añadir.');
    if (!result.ok) return;
    closeSheet('sheet-holidays');
    showToast(`${plan.toAdd.length} añadidos.`, { action: { label: 'Deshacer', onClick: result.value } });
  });
  role(sheet, 'cancel').addEventListener('click', () => closeSheet('sheet-holidays'));

  return function open(trigger) {
    const available = holidayYears();
    const thisYear = Number(now().date.slice(0, 4));
    years.render(available.map((y) => ({ value: String(y), label: String(y) })), String(available.includes(thisYear) ? thisYear : available.find((y) => y > thisYear) ?? available.at(-1)));
    scopes.set(HOLIDAY_SCOPES);
    render();
    openSheet('sheet-holidays', { trigger });
  };
}
