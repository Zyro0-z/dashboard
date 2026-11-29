// Vista «Calendario»: rejilla mensual (marcadores, sin texto) + detalle del día seleccionado.

import { dayInfo, monthGrid } from '../lib/calendar.js';
import { periodOn } from '../lib/periods.js';
import { now } from '../lib/clock.js';
import { FALLBACK_CATEGORY } from '../lib/constants.js';
import { addDays, addMonths, capitalize, formatLongDate, formatMonthTitle, parseDate, startOfMonth } from '../lib/dates.js';
import { buildDay } from '../state/day.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVar, setVisible } from '../ui/dom.js';
import { renderDayList } from '../ui/daylist.js';
import { dayListHandlers } from './today.js';

/** Selecciona un día (y lleva el mes a él). */
export function selectDate(date) {
  store.setUi({ selectedDate: date, calMonth: startOfMonth(date), detail: null });
  byId('cal-grid').querySelector(`[data-date="${date}"]`)?.focus();
}
const select = selectDate;

/** Avanza (+1) o retrocede (-1) un mes. */
export function stepCalendar(direction) {
  store.setUi({ calMonth: addMonths(store.state.ui.calMonth, direction) });
}

/** Cambia entre mes y semana. */
export function setCalendarView(view) {
  if (view === 'month' || view === 'week') store.setUi({ calView: view });
}

export function initCalendar() {
  byId('cal-prev').addEventListener('click', () => stepCalendar(-1));
  byId('cal-next').addEventListener('click', () => stepCalendar(1));
  byId('cal-today').addEventListener('click', () => select(now().date));

  byId('cal-grid').addEventListener('keydown', (event) => {
    const date = event.target?.dataset?.date;
    if (!date) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    select(addDays(date, step));
  });
}

export function renderCalendar() {
  const n = now();
  const ctx = { ...store.context(), gymUrl: store.state.prefs.gymUrl };
  const { calMonth, selectedDate } = store.state.ui;

  byId('cal-title').textContent = capitalize(formatMonthTitle(calMonth));

  const weeks = monthGrid(calMonth);
  const grid = byId('cal-grid');
  setVar(grid, '--cal-weeks', weeks.length);

  const rows = weeks.map((week) => {
    const row = clone('tpl-cal-week');
    for (const cell of week) {
      const info = dayInfo(cell.date, ctx);
      const day = clone('tpl-cal-day');
      const selected = cell.date === selectedDate;
      setData(day, {
        date: cell.date,
        density: info.density,
        state: cell.date === n.date ? 'today' : null,
        outside: !cell.inMonth,
        holiday: info.holiday,
        period: info.period ? 'yes' : null,
      });
      day.setAttribute('aria-selected', String(selected));
      day.tabIndex = selected ? 0 : -1;
      day.setAttribute('aria-label', `${formatLongDate(cell.date)}, ${info.count} ${info.count === 1 ? 'evento' : 'eventos'}`);
      setText(day, 'number', String(parseDate(cell.date).d));
      const markers = role(day, 'markers');
      markers.replaceChildren(
        ...info.markers.map(({ kind, cat }) => {
          const marker = clone('tpl-marker', 'marker');
          setData(marker, { kind, cat: cat ? ctx.categoriesById.get(cat)?.color ?? FALLBACK_CATEGORY.color : null });
          return marker;
        }),
      );
      day.addEventListener('click', () => select(cell.date));
      row.append(day);
    }
    return row;
  });
  grid.replaceChildren(...rows);

  // Si el día seleccionado no está en este mes, el primer día de la rejilla es el punto de entrada de teclado.
  if (!grid.querySelector('[aria-selected="true"]')) {
    const first = grid.querySelector('[data-date]:not([data-outside])');
    if (first) first.tabIndex = 0;
  }

  // Detalle del día seleccionado.
  const detail = byId('cal-detail');
  const { holiday, items } = buildDay(selectedDate, ctx, n);
  const hasContent = items.some((i) => i.kind !== 'now');
  setText(detail, 'title', capitalize(formatLongDate(selectedDate)));
  const period = periodOn(selectedDate, ctx.examPeriods);
  setVisible(role(detail, 'period'), Boolean(period));
  if (period) setText(detail, 'period-label', period.name || 'Exámenes');
  setVisible(role(detail, 'holiday'), Boolean(holiday));
  if (holiday) setText(detail, 'holiday-label', holiday.label || 'Festivo');
  setData(detail, { state: hasContent || holiday ? 'filled' : 'empty' });
  setVisible(role(detail, 'empty'), !hasContent && !holiday);
  renderDayList(role(detail, 'list'), hasContent ? items : [], ctx, dayListHandlers());
}
