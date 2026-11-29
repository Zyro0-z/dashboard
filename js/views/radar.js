// Vista «Entregas» (Radar): hitos por urgencia, filtros, cambio rápido de estado y calculadora de notas.

import {
  MILESTONE_TYPES, MILESTONE_TYPE_LABELS, STATUSES, STATUS_LABELS,
} from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { formatShortDate } from '../lib/dates.js';
import { formatNumber } from '../lib/format.js';
import { subjectGrade } from '../lib/grades.js';
import { sortRadar } from '../lib/urgency.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVar, setVisible } from '../ui/dom.js';
import { STATUS_ICON } from '../ui/daylist.js';
import { setIcon } from '../ui/icons.js';
import { openers } from './openers.js';

export function initRadar() {
  const toggle = byId('grades-toggle');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    byId('grades-panel').hidden = !open;
    setData(byId('grades-section'), { state: open ? 'open' : 'closed' });
  });
}

function toggleInSet(setName, value) {
  const next = new Set(store.state.ui[setName]);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  store.setUi({ [setName]: next });
  // La lista se vuelve a pintar: devolver el foco al chip pulsado.
  byId('panel-radar').querySelector(`[data-group="${setName}"][data-value="${value}"]`)?.focus();
}

function renderFilters(ctx) {
  const { filterTypes, filterSubjects } = store.state.ui;

  byId('radar-filters-type').replaceChildren(
    ...MILESTONE_TYPES.map((type) => {
      const chip = clone('tpl-chip');
      setData(chip, { value: type, group: 'filterTypes', type });
      chip.setAttribute('aria-pressed', String(filterTypes.has(type)));
      setIcon(role(chip, 'icon'), type);
      setText(chip, 'label', MILESTONE_TYPE_LABELS[type]);
      chip.addEventListener('click', () => toggleInSet('filterTypes', type));
      return chip;
    }),
  );

  byId('radar-filters-subject').replaceChildren(
    ...ctx.termSubjects.map((subject) => {
      const chip = clone('tpl-chip');
      setData(chip, { value: subject.id, group: 'filterSubjects', subject: subject.color });
      chip.setAttribute('aria-pressed', String(filterSubjects.has(subject.id)));
      role(chip, 'icon').hidden = true;
      setText(chip, 'label', subject.code);
      chip.addEventListener('click', () => toggleInSet('filterSubjects', subject.id));
      return chip;
    }),
  );
}

function renderRow({ milestone: m, urgency, text }, ctx) {
  const subject = ctx.subjectsById.get(m.subjectId);
  const row = clone('tpl-milestone-row');
  setData(row, { urgency, type: m.type, status: m.status, subject: subject?.color });
  setIcon(role(row, 'icon'), m.type);
  setText(row, 'title', m.title);
  setText(row, 'subject', subject?.code ?? '');
  setText(row, 'type', MILESTONE_TYPE_LABELS[m.type]);
  setText(row, 'date', formatShortDate(m.date));
  setText(row, 'time', m.time ?? '');
  role(row, 'time').hidden = !m.time;
  setText(row, 'countdown', text);

  setText(row, 'weight', `${formatNumber(m.weight)} %`);
  role(row, 'weight').hidden = !m.weight;
  setText(row, 'grade', typeof m.grade === 'number' ? `Nota ${formatNumber(m.grade)}` : '');
  role(row, 'grade').hidden = typeof m.grade !== 'number';

  const progress = role(row, 'progress');
  const total = m.checklist.length;
  if (total) {
    const done = m.checklist.filter((i) => i.done).length;
    progress.textContent = `${done}/${total}`;
    setVar(progress, '--progress', Math.round((done / total) * 100));
    progress.hidden = false;
  }

  role(row, 'open').addEventListener('click', (event) => openers.milestone(m, event.currentTarget));

  const statusBtn = role(row, 'status-btn');
  const nextStatus = STATUSES[(STATUSES.indexOf(m.status) + 1) % STATUSES.length];
  setIcon(role(row, 'status-icon'), STATUS_ICON[m.status]);
  setText(row, 'status-label', STATUS_LABELS[m.status]);
  statusBtn.setAttribute('aria-label', `Estado: ${STATUS_LABELS[m.status]}. Cambiar a ${STATUS_LABELS[nextStatus]}`);
  statusBtn.addEventListener('click', () => store.saveMilestone({ ...m, status: nextStatus }));
  return row;
}

function renderGrades(ctx) {
  const cards = [];
  for (const subject of ctx.termSubjects) {
    const list = ctx.milestones.filter((m) => m.subjectId === subject.id);
    if (!list.length) continue;
    const g = subjectGrade(list, store.state.prefs.targets);
    const card = clone('tpl-grade-card');
    setData(card, { subject: subject.color, state: g.state, plan: g.plan });
    setText(card, 'title', subject.name);
    setText(card, 'code', subject.code);
    setText(card, 'accumulated', formatNumber(g.accumulated));
    setText(card, 'graded', `${formatNumber(g.gradedWeight)} %`);
    setText(card, 'remaining', `${formatNumber(g.remainingWeight)} %`);
    setVar(role(card, 'bar'), '--grade-pct', Math.max(0, Math.min(100, Math.round(g.accumulated * 10))));

    const message = role(card, 'message');
    let text = '';
    if (g.state === 'overweight') text = `Los pesos suman ${formatNumber(g.totalWeight)} %: revisa los hitos.`;
    else if (g.state === 'no-remaining') text = 'No queda peso por evaluar.';
    else if (g.plan === 'incomplete') text = `Faltan ${formatNumber(g.unplannedWeight)} % del peso por planificar.`;
    message.textContent = text;
    message.hidden = !text;

    role(card, 'targets').replaceChildren(
      ...g.targets.map((t, index) => {
        const item = clone('tpl-grade-target');
        setData(item, { target: t.target, state: t.state });
        setText(item, 'label', index === 0 ? `Aprobar (${formatNumber(t.target)})` : `Objetivo ${formatNumber(t.target)}`);
        let value = 'Inalcanzable';
        if (t.state === 'achieved') value = 'Conseguido';
        else if (t.state === 'reachable') value = `Necesitas un ${formatNumber(t.needed)} en el ${formatNumber(g.remainingWeight)} % restante`;
        setText(item, 'value', value);
        return item;
      }),
    );
    cards.push(card);
  }
  byId('grades-list').replaceChildren(...cards);
  setVisible(byId('grades-empty'), cards.length === 0);
}

export function renderRadar() {
  const n = now();
  const ctx = store.context();
  const { filterTypes } = store.state.ui;
  // Ignora filtros de asignaturas que ya no están en el cuatrimestre activo (o se han borrado).
  const filterSubjects = new Set([...store.state.ui.filterSubjects].filter((id) => ctx.termSubjects.some((s) => s.id === id)));

  renderFilters(ctx);

  const visible = ctx.milestones.filter(
    (m) => (filterTypes.size === 0 || filterTypes.has(m.type)) && (filterSubjects.size === 0 || filterSubjects.has(m.subjectId)),
  );
  const rows = sortRadar(visible, n).map((r) => renderRow(r, ctx));
  const list = byId('radar-list');
  list.replaceChildren(...rows);
  setData(list, { state: rows.length ? 'filled' : 'empty' });

  const empty = byId('radar-empty');
  setVisible(empty, rows.length === 0);
  setText(empty, 'text', ctx.milestones.length ? 'Ningún hito coincide con los filtros.' : 'No hay entregas pendientes.');

  renderGrades(ctx);
}
