// Vista «Hoy»: timeline del día, siguiente actividad y banner de alerta.

import { CLASS_TYPE_LABELS, MILESTONE_TYPE_LABELS } from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { capitalize, diffDays, formatLongDate } from '../lib/dates.js';
import { formatDuration } from '../lib/format.js';
import { findNext } from '../lib/timeline.js';
import { alertInfo } from '../lib/urgency.js';
import { buildDay } from '../state/day.js';
import * as store from '../state/store.js';
import { byId, role, setData, setText, setVisible } from '../ui/dom.js';
import { renderDayList } from '../ui/daylist.js';
import { setIcon } from '../ui/icons.js';
import { setView } from '../ui/tabs.js';
import { openers } from './openers.js';

export function initToday() {
  role(byId('alert-banner'), 'go').addEventListener('click', () => setView('radar'));
}

/** Acciones comunes a las listas de día (Hoy y Calendario). */
export function dayListHandlers() {
  return {
    onClass(item, trigger) {
      const existing = item.ref.exceptionId ? store.state.exceptions.find((x) => x.id === item.ref.exceptionId) : null;
      openers.exception(existing ?? null, trigger, { date: item.date, blockId: item.ref.blockId, kind: 'cancel' });
    },
    onMilestone: (milestone, trigger) => openers.milestone(milestone, trigger),
    onGymToggle: (date, done) => store.setGymDone(date, done),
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
  if (item.kind === 'class') {
    const c = item.ref;
    title = ctx.subjectsById.get(c.subjectId)?.name ?? 'Clase';
    detail = `${c.start}–${c.end} · ${CLASS_TYPE_LABELS[c.type]}${c.room ? ` · ${c.room}` : ''}`;
    setIcon(icon, { theory: 'type-theory', practice: 'type-practice', lab: 'type-lab' }[c.type]);
  } else if (item.kind === 'gym') {
    title = `Gimnasio · ${item.ref.name}`;
    detail = item.ref.time;
    setIcon(icon, 'gym');
  } else {
    title = item.ref.title;
    detail = `${item.ref.time} · ${MILESTONE_TYPE_LABELS[item.ref.type]}`;
    setIcon(icon, item.ref.type);
  }
  setText(card, 'title', title);
  setText(card, 'meta', next.date === n.date ? detail : `${dayLabel(next.date, n.date)} · ${detail}`);
  setText(
    card,
    'countdown',
    next.current ? `En curso · termina en ${formatDuration(next.minutes)}` : `Empieza en ${formatDuration(next.minutes)}`,
  );
}

function renderAlert(ctx, n) {
  const banner = byId('alert-banner');
  const info = alertInfo(ctx.milestones, n);
  setVisible(banner, Boolean(info));
  if (!info) return;
  setData(banner, { state: info.state });
  const [first, ...rest] = info.items;
  const prefix = info.state === 'today' ? 'Hoy' : 'En las próximas 48 h';
  setText(banner, 'text', `${prefix}: ${first.milestone.title}${rest.length ? ` y ${rest.length} más` : ''}`);
}

export function renderToday() {
  const n = now();
  const ctx = { ...store.context(), gymUrl: store.state.prefs.gymUrl };

  byId('today-date').textContent = capitalize(formatLongDate(n.date));

  const { holiday, items } = buildDay(n.date, ctx, n);
  const holidayEl = byId('today-holiday');
  setVisible(holidayEl, Boolean(holiday));
  if (holiday) setText(holidayEl, 'label', holiday.label || 'Festivo');

  renderAlert(ctx, n);
  renderNext(ctx, n);

  const timeline = byId('timeline');
  const hasContent = items.some((i) => i.kind !== 'now');
  setData(timeline, { state: hasContent ? 'filled' : 'empty' });
  setVisible(byId('today-empty'), !hasContent);
  renderDayList(timeline, hasContent ? items : [], ctx, dayListHandlers());
}
