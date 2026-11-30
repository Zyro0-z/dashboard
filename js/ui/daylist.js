// Render de las listas de día (timeline de Hoy y detalle del Calendario) clonando plantillas.
// Elementos: clase (data-subject), actividad recurrente y evento (data-cat + data-emphasis), gimnasio.

import { categoryOf } from '../lib/categories.js';
import { CLASS_TYPE_LABELS, STATUS_LABELS } from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { gymStreak } from '../lib/gym.js';
import { clone, role, setData, setText, setVar } from './dom.js';
import { bindEventActions } from './eventactions.js';
import { setIcon } from './icons.js';

export const CLASS_TYPE_ICON = { theory: 'type-theory', practice: 'type-practice', lab: 'type-lab' };
export const STATUS_ICON = { pending: 'status-pending', progress: 'status-progress', done: 'status-done' };

const BADGE = { cancelled: 'Cancelada', moved: 'Cambiada', holiday: 'Festivo' };

/** Atributos de categoría para el CSS: color (1-12) y énfasis. */
export const catAttrs = (category) => ({ cat: category.color, emphasis: category.emphasis });

function fillOriginal(root, item) {
  const original = role(root, 'original');
  const c = item.ref;
  if (c.state === 'moved' && c.original) {
    original.textContent = `Antes ${c.original.start}–${c.original.end}${c.original.room ? ` · ${c.original.room}` : ''}`;
    original.hidden = false;
  }
}

function renderClass(item, ctx) {
  const c = item.ref;
  const subject = ctx.subjectsById.get(c.subjectId);
  const root = clone('tpl-timeline-item');
  setData(root, { kind: 'class', state: item.state, phase: item.phase, type: c.type, subject: subject?.color });
  setIcon(role(root, 'icon'), CLASS_TYPE_ICON[c.type]);
  setText(root, 'start', c.start);
  setText(root, 'end', c.end);
  setText(root, 'title', subject?.name ?? 'Clase');
  setText(root, 'subject', subject?.code ?? '');
  setText(root, 'type', CLASS_TYPE_LABELS[c.type] ?? '');
  setText(root, 'room', c.room);
  role(root, 'room').hidden = !c.room;
  setText(root, 'badge', BADGE[c.state] ?? '');
  role(root, 'badge').hidden = !BADGE[c.state];
  fillOriginal(root, item);
  return root;
}

const ATTEND_LABELS = { none: 'Asistencia', yes: 'Asistí', no: 'Falté' };

/** Botón de asistencia de una clase que ya empezó (ni cancelada ni en festivo): sin marcar → asistí → falté → sin marcar. */
function fillAttendance(root, item, ctx, opts) {
  const c = item.ref;
  const button = role(root, 'attend');
  const active = (c.state === 'normal' || c.state === 'moved') && item.phase !== 'upcoming';
  button.hidden = !active;
  if (!active) return;
  const mark = ctx.attendance?.find((a) => a.blockId === c.blockId && a.date === item.date);
  const value = mark ? (mark.attended ? 'yes' : 'no') : 'none';
  setData(button, { attendance: value });
  button.setAttribute('aria-pressed', String(value !== 'none'));
  setText(button, 'attend-label', ATTEND_LABELS[value]);
  button.addEventListener('click', () => opts.onAttend?.({ blockId: c.blockId, subjectId: c.subjectId, date: item.date }, mark ? mark.attended : null));
}

function renderActivity(item, ctx) {
  const a = item.ref;
  const category = categoryOf(ctx.categoriesById, a.categoryId);
  const root = clone('tpl-timeline-item');
  setData(root, { kind: 'activity', state: item.state, phase: item.phase, ...catAttrs(category) });
  setIcon(role(root, 'icon'), category.icon);
  setText(root, 'start', a.start);
  setText(root, 'end', a.end);
  setText(root, 'title', a.title);
  role(root, 'subject').hidden = true;
  setText(root, 'type', category.name);
  setText(root, 'room', a.room);
  role(root, 'room').hidden = !a.room;
  setText(root, 'badge', BADGE[a.state] ?? '');
  role(root, 'badge').hidden = !BADGE[a.state];
  fillOriginal(root, item);
  return root;
}

function renderEvent(item, ctx) {
  const m = item.ref;
  const subject = m.subjectId ? ctx.subjectsById.get(m.subjectId) : null;
  const category = categoryOf(ctx.categoriesById, m.categoryId);
  const root = clone('tpl-timeline-item');
  setData(root, {
    kind: 'event', state: item.state, phase: item.phase, status: m.status, allday: item.allDay, subject: subject?.color, ...catAttrs(category),
    span: m.span && m.span !== 'single' ? m.span : null, repeat: m.occurrence?.recurring ? 'yes' : null,
  });
  const multi = m.span && m.span !== 'single';
  setText(root, 'span-count', multi ? `${m.spanIndex}/${m.spanTotal}` : '');
  role(root, 'span-count').hidden = !multi;
  role(root, 'repeat-mark').hidden = !m.occurrence?.recurring;
  setIcon(role(root, 'icon'), category.icon);
  role(root, 'start').hidden = item.allDay;
  role(root, 'end').hidden = !m.endTime;
  if (!item.allDay) setText(root, 'start', m.time);
  if (m.endTime) setText(root, 'end', m.endTime);
  role(root, 'allday').hidden = !item.allDay;
  setText(root, 'title', m.title);
  setText(root, 'subject', subject?.code ?? '');
  role(root, 'subject').hidden = !subject;
  setText(root, 'type', category.name);
  setText(root, 'room', m.place);
  role(root, 'room').hidden = !m.place;
  setText(root, 'badge', STATUS_LABELS[m.status] ?? '');

  const progress = role(root, 'progress');
  const total = m.checklist.length;
  if (total) {
    const done = m.checklist.filter((i) => i.done).length;
    progress.textContent = `${done}/${total}`;
    setVar(progress, '--progress', Math.round((done / total) * 100));
    progress.hidden = false;
  }
  bindEventActions(root, m);
  return root;
}

function renderGym(item, ctx, opts) {
  const gym = item.ref;
  const root = clone('tpl-gym-block');
  setData(root, { state: item.state, phase: item.phase });
  setText(root, 'start', gym.time);
  setText(root, 'title', gym.name);
  role(root, 'badge').hidden = !gym.done;
  const streak = role(root, 'streak');
  if (gym.date === now().date && ctx.gymRoutine) {
    const { current } = gymStreak(ctx.gymRoutine, ctx.gymDone, gym.date);
    streak.textContent = String(current);
    streak.hidden = current === 0;
  }

  const toggle = role(root, 'toggle');
  toggle.setAttribute('aria-pressed', String(gym.done));
  setText(root, 'toggle-label', gym.done ? 'Hecho' : 'Marcar hecho');
  toggle.addEventListener('click', () => opts.onGymToggle?.(gym.date, !gym.done));

  const link = role(root, 'open-app');
  if (ctx.gymUrl) {
    link.href = ctx.gymUrl;
    link.removeAttribute('aria-disabled');
    setData(link, { state: 'set' });
  } else {
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    setData(link, { state: 'unset' });
  }
  return root;
}

const RENDERERS = { class: renderClass, activity: renderActivity, event: renderEvent };

/**
 * @param {HTMLElement} list contenedor <ol>
 * @param {object[]} items salida de buildDay().items
 * @param {object} ctx contexto del store + gymUrl
 * @param {{onClass?:Function,onActivity?:Function,onEvent?:Function,onGymToggle?:Function,compact?:boolean}} opts `compact`: agenda de Hoy, sin botón de asistencia (se marca en el detalle del Calendario)
 */
export function renderDayList(list, items, ctx, opts = {}) {
  const nodes = items.map((item) => {
    if (item.kind === 'now') {
      const root = clone('tpl-now');
      setText(root, 'time', item.time);
      return root;
    }
    if (item.kind === 'gym') return renderGym(item, ctx, opts);
    const root = RENDERERS[item.kind](item, ctx);
    if (item.kind === 'class' && !opts.compact) fillAttendance(root, item, ctx, opts);
    role(root, 'open').addEventListener('click', (event) => {
      if (item.kind === 'class') opts.onClass?.(item, event.currentTarget);
      else if (item.kind === 'activity') opts.onActivity?.(item, event.currentTarget);
      else opts.onEvent?.(item.ref, event.currentTarget);
    });
    return root;
  });
  list.replaceChildren(...nodes);
}
