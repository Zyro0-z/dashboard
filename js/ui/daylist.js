// Render de las listas de día (timeline de Hoy y detalle del Calendario) clonando plantillas.

import { CLASS_TYPE_LABELS, MILESTONE_TYPE_LABELS, STATUS_LABELS } from '../lib/constants.js';
import { clone, role, setData, setText } from './dom.js';
import { setIcon } from './icons.js';

export const CLASS_TYPE_ICON = { theory: 'type-theory', practice: 'type-practice', lab: 'type-lab' };
export const STATUS_ICON = { pending: 'status-pending', progress: 'status-progress', done: 'status-done' };

const CLASS_BADGE = { cancelled: 'Cancelada', moved: 'Cambiada', holiday: 'Festivo' };

function renderClass(item, ctx) {
  const c = item.ref;
  const subject = ctx.subjectsById.get(c.subjectId);
  const root = clone('tpl-timeline-item');
  setData(root, { kind: 'class', state: item.state, phase: item.phase, type: c.type, subject: subject?.color });
  setIcon(role(root, 'icon'), CLASS_TYPE_ICON[c.type]);
  setText(root, 'start', c.start);
  setText(root, 'end', c.end);
  setText(root, 'title', subject?.name ?? 'Asignatura');
  setText(root, 'subject', subject?.code ?? '');
  setText(root, 'type', CLASS_TYPE_LABELS[c.type] ?? '');
  setText(root, 'room', c.room);
  role(root, 'room').hidden = !c.room;
  setText(root, 'badge', CLASS_BADGE[c.state] ?? '');
  role(root, 'badge').hidden = !CLASS_BADGE[c.state];
  const original = role(root, 'original');
  if (c.state === 'moved' && c.original) {
    original.textContent = `Antes: ${c.original.start}–${c.original.end}${c.original.room ? ` · ${c.original.room}` : ''}`;
    original.hidden = false;
  }
  return root;
}

function renderMilestone(item, ctx) {
  const m = item.ref;
  const subject = ctx.subjectsById.get(m.subjectId);
  const root = clone('tpl-timeline-item');
  setData(root, {
    kind: 'milestone', state: item.state, phase: item.phase, type: m.type, status: m.status, subject: subject?.color, allday: item.allDay,
  });
  setIcon(role(root, 'icon'), m.type);
  role(root, 'start').hidden = item.allDay;
  role(root, 'end').hidden = true;
  if (!item.allDay) setText(root, 'start', m.time);
  role(root, 'allday').hidden = !item.allDay;
  setText(root, 'title', m.title);
  setText(root, 'subject', subject?.code ?? '');
  setText(root, 'type', MILESTONE_TYPE_LABELS[m.type] ?? '');
  role(root, 'room').hidden = true;
  setText(root, 'badge', STATUS_LABELS[m.status] ?? '');
  return root;
}

function renderGym(item, ctx, opts) {
  const gym = item.ref;
  const root = clone('tpl-gym-block');
  setData(root, { state: item.state, phase: item.phase });
  setText(root, 'start', gym.time);
  setText(root, 'title', gym.name);
  role(root, 'badge').hidden = !gym.done;

  const toggle = role(root, 'toggle');
  toggle.setAttribute('aria-pressed', String(gym.done));
  setText(root, 'toggle-label', gym.done ? 'Completado' : 'Marcar completado');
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

/**
 * @param {HTMLElement} list contenedor <ol>
 * @param {object[]} items salida de buildDay().items
 * @param {object} ctx contexto del store + gymUrl
 * @param {{onClass?:Function,onMilestone?:Function,onGymToggle?:Function}} opts
 */
export function renderDayList(list, items, ctx, opts = {}) {
  const nodes = items.map((item) => {
    if (item.kind === 'now') {
      const root = clone('tpl-now');
      setText(root, 'time', item.time);
      return root;
    }
    if (item.kind === 'gym') return renderGym(item, ctx, opts);
    const root = item.kind === 'class' ? renderClass(item, ctx) : renderMilestone(item, ctx);
    role(root, 'open').addEventListener('click', (event) => {
      if (item.kind === 'class') opts.onClass?.(item, event.currentTarget);
      else opts.onMilestone?.(item.ref, event.currentTarget);
    });
    return root;
  });
  list.replaceChildren(...nodes);
}
