// Vista «Hoy»: agenda del día, siguiente elemento y banner de alerta.

import { categoryOf } from '../lib/categories.js';
import { CLASS_TYPE_LABELS } from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { backupReminder } from '../lib/storageinfo.js';
import { loadBackupDismissed, loadLastBackup, saveBackupDismissed } from '../db/prefs.js';
import { addDays, capitalize, diffDays, formatLongDate, WEEKDAY_NAMES } from '../lib/dates.js';
import { expandEvents, radarInstances } from '../lib/events.js';
import { formatDuration } from '../lib/format.js';
import { periodOn } from '../lib/periods.js';
import { nextAttendance } from '../lib/stats.js';
import { gymStreak, gymWeek } from '../lib/gym.js';
import { gymDayState, nextImportant, todayEventCounts } from '../lib/summary.js';
import { findNext } from '../lib/timeline.js';
import { alertInfo } from '../lib/urgency.js';
import { buildDay } from '../state/day.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVisible } from '../ui/dom.js';
import { renderDayList } from '../ui/daylist.js';
import { guarded } from '../ui/guard.js';
import { setIcon } from '../ui/icons.js';
import { setView } from '../ui/tabs.js';
import { openers } from './openers.js';

function renderBackupBanner(n) {
  const banner = byId('backup-banner');
  const hasData = store.state.events.length + store.state.subjects.length + store.state.activities.length > 0;
  const reminder = backupReminder({
    lastStamp: loadLastBackup(), backupDays: store.state.prefs.backupDays, today: n.date, dismissedDate: loadBackupDismissed(), hasData,
  });
  setVisible(banner, reminder.show);
  if (reminder.show) setText(banner, 'text', reminder.days === null ? 'Sin copia' : `Sin copia hace ${reminder.days} d`);
}

export function initToday() {
  const banner = byId('backup-banner');
  role(banner, 'export').addEventListener('click', () => byId('btn-export-backup').click());
  role(banner, 'dismiss').addEventListener('click', () => {
    saveBackupDismissed(now().date);
    store.setUi({ backupAt: `dismissed-${now().date}` });
  });
  role(byId('alert-banner'), 'go').addEventListener('click', () => setView('radar'));
  const importantKpi = byId('kpi-strip').querySelector('[data-kpi="important"]');
  role(importantKpi, 'open').addEventListener('click', (event) => {
    if (importantEvent) openers.event(importantEvent, event.currentTarget);
  });
}

/** Acciones comunes a las listas de día (Hoy y Calendario). */
export function dayListHandlers() {
  return {
    onClass(item, trigger) {
      const existing = item.ref.exceptionId ? store.state.exceptions.find((x) => x.id === item.ref.exceptionId) : null;
      openers.exception(existing ?? null, trigger, { date: item.date, blockId: item.ref.blockId, kind: 'cancel' });
    },
    onActivity(item, trigger) {
      const existing = item.ref.exceptionId ? store.state.exceptions.find((x) => x.id === item.ref.exceptionId) : null;
      openers.exception(existing ?? null, trigger, { date: item.date, activityId: item.ref.activityId, kind: 'cancel' });
    },
    onEvent: (event, trigger) => openers.event(event, trigger),
    onGymToggle: (date, done) => guarded(() => store.setGymDone(date, done)),
    onAttend: (ref, current) => guarded(() => store.setAttendance(ref, nextAttendance(current ?? undefined))),
  };
}

function dayLabel(date, today) {
  const diff = diffDays(today, date);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  return capitalize(formatLongDate(date));
}

function renderNext(ctx, n) {
  const card = byId('next-card');
  const next = findNext({ now: n, getItems: (date) => buildDay(date, ctx, n).items });
  const icon = role(card, 'icon');
  const filled = Boolean(next);
  setData(card, { state: filled ? 'filled' : 'empty', kind: filled ? next.item.kind : 'none' });
  for (const name of ['title', 'meta', 'countdown']) role(card, name).hidden = !filled;
  icon.hidden = !filled;
  role(card, 'empty-text').hidden = filled;
  if (!filled) {
    setIcon(icon, '');
    return;
  }

  const { item } = next;
  let title = '';
  let detail = '';
  setData(card, { cat: null, emphasis: null, subject: null });
  if (item.kind === 'class') {
    const c = item.ref;
    const subject = ctx.subjectsById.get(c.subjectId);
    title = subject?.name ?? 'Clase';
    setData(card, { subject: subject?.color }); // mismo color que la tarjeta de la clase en el timeline (AG-015)
    detail = `${c.start}–${c.end} · ${CLASS_TYPE_LABELS[c.type]}${c.room ? ` · ${c.room}` : ''}`;
    setIcon(icon, { theory: 'type-theory', practice: 'type-practice', lab: 'type-lab' }[c.type]);
  } else if (item.kind === 'gym') {
    title = `Gimnasio · ${item.ref.name}`;
    detail = item.ref.time;
    setIcon(icon, 'gym');
  } else if (item.kind === 'activity') {
    const category = categoryOf(ctx.categoriesById, item.ref.categoryId);
    title = item.ref.title;
    detail = `${item.ref.start}–${item.ref.end}${item.ref.room ? ` · ${item.ref.room}` : ''}`;
    setData(card, { cat: category.color, emphasis: category.emphasis });
    setIcon(icon, category.icon);
  } else {
    const category = categoryOf(ctx.categoriesById, item.ref.categoryId);
    title = item.ref.title;
    detail = [item.ref.time, category.name].filter(Boolean).join(' · ');
    setData(card, { cat: category.color, emphasis: category.emphasis });
    setIcon(icon, category.icon);
  }
  setText(card, 'title', title);
  setText(card, 'meta', next.date === n.date ? detail : `${dayLabel(next.date, n.date)} · ${detail}`);
  setText(
    card,
    'countdown',
    next.current ? `En curso · ${formatDuration(next.minutes)}` : `En ${formatDuration(next.minutes)}`,
  );
}

let importantEvent = null; // el evento que muestra el KPI (lo abre su botón)

function setKpi(article, { state, value, label, cat = null, emphasis = null }) {
  setData(article, { state, cat, emphasis });
  setText(article, 'kpi-value', value);
  setText(article, 'kpi-label', label);
}

function renderKpis(ctx, n, items) {
  const strip = byId('kpi-strip');
  const [eventsKpi, importantKpi, gymKpi] = [...strip.querySelectorAll('[data-role="kpi"]')];

  const counts = todayEventCounts(items);
  setKpi(eventsKpi, { state: counts.total ? 'filled' : 'empty', value: counts.total ? `${counts.done}/${counts.total}` : '0', label: 'Eventos' });

  const important = nextImportant(radarInstances(ctx.events, ctx.exceptions, n.date), ctx.categoriesById, n);
  if (important) {
    const category = categoryOf(ctx.categoriesById, important.event.categoryId);
    setKpi(importantKpi, { state: 'filled', value: important.event.title, label: important.text, cat: category.color, emphasis: category.emphasis });
    setIcon(role(importantKpi, 'icon'), category.icon);
  } else {
    setKpi(importantKpi, { state: 'empty', value: '—', label: 'Nada importante' });
    setIcon(role(importantKpi, 'icon'), 'target');
  }
  importantEvent = important?.event ?? null;

  const streak = gymStreak(ctx.gymRoutine, ctx.gymDone, n.date);
  setKpi(gymKpi, { state: streak.current ? 'filled' : 'empty', value: String(streak.current), label: 'Racha' });
  setData(gymKpi, { today: streak.todayPending ? 'pending' : null });

  const week = gymWeek(ctx.gymRoutine, ctx.gymDone, n.date);
  const widget = byId('gym-week');
  setVisible(widget, week.planned > 0);
  setData(widget, { state: week.planned ? 'filled' : 'empty' });
  setText(widget, 'gym-week-count', `${week.done}/${week.planned}`);
  role(widget, 'gym-week-days').replaceChildren(
    ...week.days.map((d) => {
      const li = clone('tpl-gym-week-day');
      setData(li, { state: gymDayState(d), today: d.today ? 'yes' : null });
      setText(li, 'label', WEEKDAY_NAMES[d.weekday - 1].slice(0, 1).toUpperCase());
      return li;
    }),
  );
}

function renderAlert(ctx, n) {
  const banner = byId('alert-banner');
  const info = alertInfo(expandEvents(ctx.events, ctx.exceptions, n.date, addDays(n.date, 3)), n);
  setVisible(banner, Boolean(info));
  if (!info) return;
  setData(banner, { state: info.state });
  const [first, ...rest] = info.items;
  const prefix = info.state === 'today' ? 'Hoy' : '48 h';
  setText(banner, 'text', `${prefix}: ${first.event.title}${rest.length ? ` +${rest.length}` : ''}`);
}

export function renderToday() {
  const n = now();
  const ctx = { ...store.context(), gymUrl: store.state.prefs.gymUrl };

  byId('today-date').textContent = capitalize(formatLongDate(n.date));

  const { holiday, items } = buildDay(n.date, ctx, n);
  const holidayEl = byId('today-holiday');
  setVisible(holidayEl, Boolean(holiday));
  if (holiday) setText(holidayEl, 'label', holiday.label || 'Festivo');

  const period = periodOn(n.date, ctx.examPeriods);
  const periodEl = byId('today-period');
  setVisible(periodEl, Boolean(period));
  if (period) setText(periodEl, 'label', period.name || 'Exámenes');

  renderBackupBanner(n);
  renderAlert(ctx, n);
  renderNext(ctx, n);
  renderKpis(ctx, n, items);

  const timeline = byId('timeline');
  const hasContent = items.some((i) => i.kind !== 'now');
  setData(timeline, { state: hasContent ? 'filled' : 'empty' });
  setVisible(byId('today-empty'), !hasContent);
  renderDayList(timeline, hasContent ? items : [], ctx, { ...dayListHandlers(), compact: true });
}
