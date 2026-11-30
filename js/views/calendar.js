// Vista «Calendario»: rejilla mensual (marcadores, sin texto) + detalle del día seleccionado.

import { dayInfo, monthGrid } from '../lib/calendar.js';
import { categoryOf } from '../lib/categories.js';
import { buildWeek, stepWeek, weekTitle, weekdayInitial } from '../lib/weekview.js';
import { bindChoice } from '../ui/chips.js';
import { setIcon } from '../ui/icons.js';
import { catAttrs, CLASS_TYPE_ICON } from '../ui/daylist.js';
import { periodOn } from '../lib/periods.js';
import { now } from '../lib/clock.js';
import { FALLBACK_CATEGORY } from '../lib/constants.js';
import { addDays, addMonths, capitalize, formatLongDate, formatMonthTitle, parseDate, startOfMonth } from '../lib/dates.js';
import { buildDay } from '../state/day.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVar, setVisible } from '../ui/dom.js';
import { renderDayList } from '../ui/daylist.js';
import { dayListHandlers } from './today.js';
import { shapeOf } from '../lib/shapes.js';

/** Selecciona un día (y lleva el mes a él). */
export function selectDate(date) {
  store.setUi({ selectedDate: date, calMonth: startOfMonth(date), detail: null });
  byId('cal-grid').querySelector(`[data-date="${date}"]`)?.focus();
}
const select = selectDate;

/** Avanza (+1) o retrocede (-1) un mes, o una semana en la vista Semana. */
export function stepCalendar(direction) {
  const { calView, selectedDate } = store.state.ui;
  if (calView === 'week') {
    const next = stepWeek(selectedDate, direction);
    store.setUi({ selectedDate: next, calMonth: startOfMonth(next), detail: null });
  } else {
    store.setUi({ calMonth: addMonths(store.state.ui.calMonth, direction) });
  }
}

/** Cambia entre mes y semana. */
export function setCalendarView(view) {
  if (view === 'month' || view === 'week') store.setUi({ calView: view });
}

let viewChoice = null;

export function initCalendar() {
  viewChoice = bindChoice(byId('cal-view'), 'calview', { onChange: setCalendarView });
  viewChoice.set(store.state.ui.calView);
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

/** Bloque de la semana (clase, actividad, evento o gimnasio) con su posición en custom properties. */
function weekBlock(item, ctx, handlers) {
  const root = clone('tpl-week-block');
  const ref = item.ref;
  let icon = '';
  let title = '';
  let subtitle = '';
  let place = '';
  let start = '';
  let end = '';
  const attrs = { kind: item.kind, state: item.state, phase: item.phase, allday: item.allDay ? 'true' : null };
  if (item.kind === 'class') {
    const subject = ctx.subjectsById.get(ref.subjectId);
    Object.assign(attrs, { subject: subject?.color, type: ref.type });
    icon = CLASS_TYPE_ICON[ref.type];
    title = subject?.name ?? 'Clase';
    subtitle = subject?.code ?? '';
    place = ref.room;
    [start, end] = [ref.start, ref.end];
  } else if (item.kind === 'activity') {
    const category = categoryOf(ctx.categoriesById, ref.categoryId);
    Object.assign(attrs, catAttrs(category));
    icon = category.icon;
    title = ref.title;
    place = ref.room;
    [start, end] = [ref.start, ref.end];
  } else if (item.kind === 'gym') {
    icon = 'gym';
    title = ref.name;
    start = ref.time;
  } else {
    const category = categoryOf(ctx.categoriesById, ref.categoryId);
    const subject = ref.subjectId ? ctx.subjectsById.get(ref.subjectId) : null;
    Object.assign(attrs, { status: ref.status, subject: subject?.color, ...catAttrs(category) });
    icon = category.icon;
    title = ref.title;
    subtitle = subject?.code ?? '';
    place = ref.place;
    start = item.allDay ? '' : ref.time;
    end = ref.endTime ?? '';
  }
  setData(root, attrs);
  setIcon(role(root, 'icon'), icon);
  setText(root, 'start', start);
  role(root, 'start').hidden = !start;
  setText(root, 'end', end);
  role(root, 'end').hidden = !end;
  setText(root, 'title', title);
  setText(root, 'subject', subtitle);
  role(root, 'subject').hidden = !subtitle;
  setText(root, 'room', place);
  role(root, 'room').hidden = !place;
  const open = role(root, 'open');
  if (item.kind === 'gym') {
    open.setAttribute('aria-pressed', String(Boolean(ref.done)));
    open.addEventListener('click', () => handlers.onGymToggle?.(ref.date, !ref.done));
  } else {
    open.addEventListener('click', (event) => {
      if (item.kind === 'class') handlers.onClass?.(item, event.currentTarget);
      else if (item.kind === 'activity') handlers.onActivity?.(item, event.currentTarget);
      else handlers.onEvent?.(ref, event.currentTarget);
    });
  }
  return root;
}

/** Semana de `selectedDate`: rejilla de horas (escritorio) o agenda vertical (móvil); el CSS decide con data-layout. */
function renderWeek(ctx, n) {
  const { selectedDate } = store.state.ui;
  const handlers = dayListHandlers();
  const week = buildWeek(selectedDate, (date) => buildDay(date, ctx, n), n);
  byId('cal-title').textContent = weekTitle(selectedDate);

  const view = byId('week-view');
  setVar(view, '--grid-minutes', week.grid.minutes);
  setData(view, { state: week.days.some((d) => d.count > 0 || d.holiday) ? 'filled' : 'empty' });

  byId('week-hours').replaceChildren(
    ...week.grid.hours.map((hour) => {
      const item = clone('tpl-week-hour');
      setText(item, 'label', `${String(hour).padStart(2, '0')}:00`);
      setVar(item, '--start', hour * 60 - week.grid.startMin);
      return item;
    }),
  );

  byId('week-days').replaceChildren(
    ...week.days.map((day) => {
      const root = clone('tpl-week-day');
      const selected = day.date === selectedDate;
      setData(root, { date: day.date, state: day.date === n.date ? 'today' : null, selected: selected ? 'true' : null, holiday: day.holiday ? 'true' : null, count: day.count });
      setText(root, 'weekday', weekdayInitial(day.date));
      setText(root, 'number', String(parseDate(day.date).d));
      const head = role(root, 'day-head');
      head.setAttribute('aria-pressed', String(selected));
      head.setAttribute('aria-label', `${formatLongDate(day.date)}, ${day.count} ${day.count === 1 ? 'evento' : 'eventos'}`);
      head.addEventListener('click', () => store.setUi({ selectedDate: day.date, calMonth: startOfMonth(day.date), detail: null }));
      setText(root, 'count', String(day.count));
      role(root, 'count').hidden = day.count === 0;
      setText(root, 'holiday', day.holiday?.label || 'Festivo');
      role(root, 'holiday').hidden = !day.holiday;
      role(root, 'allday').replaceChildren(...day.allDay.map((item) => weekBlock(item, ctx, handlers)));
      role(root, 'slots').replaceChildren(
        ...day.blocks.map(({ item, start, span, lane, lanes }) => {
          const block = weekBlock(item, ctx, handlers);
          setVar(block, '--start', start);
          setVar(block, '--span', span);
          setVar(block, '--lane', lane);
          setVar(block, '--lanes', lanes);
          return block;
        }),
      );
      const nowLine = role(root, 'now');
      nowLine.hidden = day.now === null;
      if (day.now !== null) setVar(nowLine, '--start', day.now);
      return root;
    }),
  );
}

export function renderCalendar() {
  const n = now();
  const ctx = { ...store.context(), gymUrl: store.state.prefs.gymUrl };
  const { calMonth, selectedDate, calView } = store.state.ui;

  const week = calView === 'week';
  setData(byId('panel-calendar'), { calview: calView });
  viewChoice?.set(calView);
  setVisible(byId('month-view'), !week);
  setVisible(byId('week-view'), week);
  byId('cal-prev').setAttribute('aria-label', week ? 'Semana anterior' : 'Mes anterior');
  byId('cal-next').setAttribute('aria-label', week ? 'Semana siguiente' : 'Mes siguiente');
  if (week) {
    renderWeek(ctx, n);
    return;
  }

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
          const color = cat ? ctx.categoriesById.get(cat)?.color ?? FALLBACK_CATEGORY.color : null;
          setData(marker, { kind, cat: color, shape: shapeOf(color) });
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
