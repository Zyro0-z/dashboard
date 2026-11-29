// Panel de detalle de escritorio (#detail-pane): el día seleccionado (Calendario) o de hoy, o un evento elegido en «Próximos».
// Solo se pinta con el diseño `regular`; en compacto el panel está oculto y no cuesta nada.

import { categoryOf } from '../lib/categories.js';
import { now } from '../lib/clock.js';
import { formatShortDate, formatLongDate, capitalize } from '../lib/dates.js';
import { formatNumber } from '../lib/format.js';
import { periodOn } from '../lib/periods.js';
import { buildDay } from '../state/day.js';
import * as store from '../state/store.js';
import { byId, role, setData, setText, setVisible } from '../ui/dom.js';
import { renderDayList } from '../ui/daylist.js';
import { catAttrs } from '../ui/daylist.js';
import { setIcon } from '../ui/icons.js';
import { isRegular } from '../ui/layout.js';
import { currentView } from '../ui/tabs.js';
import { STATUS_LABELS } from '../lib/constants.js';
import { dayListHandlers } from './today.js';
import { openers } from './openers.js';

/** Muestra un evento (instancia de «Próximos») en el panel de detalle. */
export function showEventDetail(event) {
  store.setUi({ detail: { kind: 'event', event } });
}

/** Vuelve a mostrar el día. */
export function clearDetail() {
  if (store.state.ui.detail) store.setUi({ detail: null });
}

/** Fecha del día que enseña el panel: la seleccionada en Calendario; en el resto de pestañas, hoy. */
export function detailDate() {
  return currentView() === 'calendar' ? store.state.ui.selectedDate : now().date;
}

/** Evento a mostrar, con los datos vigentes (si se borró o ya no existe, null). */
function liveEvent() {
  const detail = store.state.ui.detail;
  if (!detail || detail.kind !== 'event') return null;
  const base = store.state.events.find((e) => e.id === detail.event.id);
  if (!base) return null;
  return { ...base, date: detail.event.date, occurrence: detail.event.occurrence };
}

export function initDetail() {
  const pane = byId('detail-pane');
  role(pane, 'detail-back').addEventListener('click', clearDetail);
  role(pane, 'detail-add').addEventListener('click', (event) => openers.quickAdd(event.currentTarget, { date: detailDate() }));
  role(pane, 'event-edit').addEventListener('click', (event) => {
    const shown = liveEvent();
    if (shown) openers.event(shown, event.currentTarget);
  });
}

function renderEvent(pane, ctx, m) {
  const card = role(pane, 'detail-event');
  const category = categoryOf(ctx.categoriesById, m.categoryId);
  const subject = m.subjectId ? ctx.subjectsById.get(m.subjectId) : null;
  setData(card, { status: m.status, subject: subject?.color, ...catAttrs(category) });
  setIcon(role(card, 'event-icon'), category.icon);
  setText(card, 'event-title', m.title);
  setText(card, 'event-type', category.name);
  setText(card, 'event-subject', subject?.name ?? '');
  role(card, 'event-subject').hidden = !subject;
  const dates = m.date ? `${formatShortDate(m.date)}${m.endDate && m.endDate > m.date ? ` – ${formatShortDate(m.endDate)}` : ''}` : '';
  const times = m.time ? `${m.time}${m.endTime ? `–${m.endTime}` : ''}` : '';
  setText(card, 'event-when', [dates, times].filter(Boolean).join(' · '));
  role(card, 'event-when').hidden = !dates && !times;
  setText(card, 'event-place', m.place);
  role(card, 'event-place').hidden = !m.place;
  setText(card, 'event-notes', m.notes);
  role(card, 'event-notes').hidden = !m.notes;
  const gradeText = [category.graded && m.weight ? `${formatNumber(m.weight)} %` : '', category.graded && typeof m.grade === 'number' ? formatNumber(m.grade) : '']
    .filter(Boolean).join(' · ');
  setText(card, 'event-grade', gradeText);
  role(card, 'event-grade').hidden = !gradeText;
  const total = m.checklist.length;
  setText(card, 'event-progress', total ? `${m.checklist.filter((i) => i.done).length}/${total}` : '');
  role(card, 'event-progress').hidden = !total;
  setText(card, 'event-status', STATUS_LABELS[m.status] ?? '');
}

export function renderDetail() {
  if (!isRegular()) return;
  const pane = byId('detail-pane');
  const n = now();
  const ctx = { ...store.context(), gymUrl: store.state.prefs.gymUrl };
  const shown = liveEvent();
  const kind = shown ? 'event' : 'day';
  setData(pane, { kind });
  role(pane, 'detail-back').hidden = !shown;
  setVisible(role(pane, 'detail-event'), Boolean(shown));
  setVisible(role(pane, 'detail-day'), !shown);
  role(pane, 'detail-add').hidden = Boolean(shown);

  if (shown) {
    setData(pane, { state: 'filled' });
    setText(pane, 'detail-title', 'Evento');
    renderEvent(pane, ctx, shown);
    return;
  }

  const date = detailDate();
  setText(pane, 'detail-title', capitalize(formatLongDate(date)));
  const { holiday, items } = buildDay(date, ctx, n);
  const hasContent = items.some((i) => i.kind !== 'now');
  const period = periodOn(date, ctx.examPeriods);
  setVisible(role(pane, 'period'), Boolean(period));
  if (period) setText(pane, 'period-label', period.name || 'Exámenes');
  setVisible(role(pane, 'holiday'), Boolean(holiday));
  if (holiday) setText(pane, 'holiday-label', holiday.label || 'Festivo');
  setData(pane, { state: hasContent || holiday ? 'filled' : 'empty' });
  setVisible(role(pane, 'empty'), !hasContent && !holiday);
  renderDayList(role(pane, 'detail-list'), hasContent ? items : [], ctx, dayListHandlers());
}
