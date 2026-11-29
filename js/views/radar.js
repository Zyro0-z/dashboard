// Vista «Próximos» (id técnico: radar): eventos por urgencia, filtros por categoría y asignatura,
// cambio rápido de estado y calculadora de notas (solo con eventos de categorías con nota y asignatura).

import { categoryOf, gradedEvents } from '../lib/categories.js';
import { STATUSES, STATUS_LABELS } from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { formatShortDate } from '../lib/dates.js';
import { formatNumber } from '../lib/format.js';
import { subjectGrade } from '../lib/grades.js';
import { limitRadar, sortRadar } from '../lib/urgency.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText, setVar, setVisible } from '../ui/dom.js';
import { STATUS_ICON, catAttrs } from '../ui/daylist.js';
import { guarded } from '../ui/guard.js';
import { setIcon } from '../ui/icons.js';
import { showToast } from '../ui/toast.js';
import { openers } from './openers.js';

export function initRadar() {
  byId('radar-more').addEventListener('click', () => store.setUi({ radarAll: true }));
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
  const { filterCategories, filterSubjects } = store.state.ui;

  byId('radar-filters-category').replaceChildren(
    ...ctx.categories.map((category) => {
      const chip = clone('tpl-chip');
      setData(chip, { value: category.id, group: 'filterCategories', ...catAttrs(category) });
      chip.setAttribute('aria-pressed', String(filterCategories.has(category.id)));
      setIcon(role(chip, 'icon'), category.icon);
      setText(chip, 'label', category.name);
      chip.addEventListener('click', () => toggleInSet('filterCategories', category.id));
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

function renderRow({ event: m, urgency, text }, ctx) {
  const subject = m.subjectId ? ctx.subjectsById.get(m.subjectId) : null;
  const category = categoryOf(ctx.categoriesById, m.categoryId);
  const row = clone('tpl-event-row');
  setData(row, { urgency, status: m.status, subject: subject?.color, ...catAttrs(category) });
  setIcon(role(row, 'icon'), category.icon);
  setText(row, 'title', m.title);
  setText(row, 'subject', subject?.code ?? '');
  role(row, 'subject').hidden = !subject;
  setText(row, 'type', category.name);
  setText(row, 'date', formatShortDate(m.date));
  setText(row, 'time', m.time ?? '');
  role(row, 'time').hidden = !m.time;
  setText(row, 'countdown', text);

  setText(row, 'weight', `${formatNumber(m.weight)} %`);
  role(row, 'weight').hidden = !(category.graded && m.weight);
  setText(row, 'grade', typeof m.grade === 'number' ? formatNumber(m.grade) : '');
  role(row, 'grade').hidden = !(category.graded && typeof m.grade === 'number');

  const progress = role(row, 'progress');
  const total = m.checklist.length;
  if (total) {
    const done = m.checklist.filter((i) => i.done).length;
    progress.textContent = `${done}/${total}`;
    setVar(progress, '--progress', Math.round((done / total) * 100));
    progress.hidden = false;
  }

  role(row, 'open').addEventListener('click', (event) => openers.event(m, event.currentTarget));

  const statusBtn = role(row, 'status-btn');
  const nextStatus = STATUSES[(STATUSES.indexOf(m.status) + 1) % STATUSES.length];
  setIcon(role(row, 'status-icon'), STATUS_ICON[m.status]);
  setText(row, 'status-label', STATUS_LABELS[m.status]);
  statusBtn.setAttribute('aria-label', `${STATUS_LABELS[m.status]}. Pasar a ${STATUS_LABELS[nextStatus]}`);
  statusBtn.addEventListener('click', async () => {
    const result = await guarded(() => store.setEventStatus(m.id, nextStatus));
    if (result.ok) showToast(`${STATUS_LABELS[nextStatus]}.`, { action: { label: 'Deshacer', onClick: result.value } });
  });
  return row;
}

function renderGrades(ctx) {
  const graded = gradedEvents(ctx.events, ctx.categories);
  const cards = [];
  for (const subject of ctx.termSubjects) {
    const list = graded.filter((m) => m.subjectId === subject.id);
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
    if (g.state === 'overweight') text = `Pesos: ${formatNumber(g.totalWeight)} %`;
    else if (g.state === 'no-remaining') text = 'Sin peso restante';
    else if (g.plan === 'incomplete') text = `Sin planificar: ${formatNumber(g.unplannedWeight)} %`;
    message.textContent = text;
    message.hidden = !text;

    role(card, 'targets').replaceChildren(
      ...g.targets.map((t, index) => {
        const item = clone('tpl-grade-target');
        setData(item, { target: t.target, state: t.state });
        setText(item, 'label', index === 0 ? `Aprobar ${formatNumber(t.target)}` : `Objetivo ${formatNumber(t.target)}`);
        let value = 'Inalcanzable';
        if (t.state === 'achieved') value = 'Conseguido';
        else if (t.state === 'reachable') value = `${formatNumber(t.needed)} en el ${formatNumber(g.remainingWeight)} %`;
        setText(item, 'value', value);
        return item;
      }),
    );
    cards.push(card);
  }
  byId('grades-list').replaceChildren(...cards);
  // El bloque solo existe si hay algo que calcular.
  setVisible(byId('grades-section'), cards.length > 0);
}

export function renderRadar() {
  const n = now();
  const ctx = store.context();
  const { filterCategories } = store.state.ui;
  // Ignora filtros que ya no existen (asignatura de otro cuatrimestre o categoría borrada).
  const filterSubjects = new Set([...store.state.ui.filterSubjects].filter((id) => ctx.termSubjects.some((s) => s.id === id)));

  renderFilters(ctx);

  const visible = ctx.events.filter(
    (m) => (filterCategories.size === 0 || filterCategories.has(m.categoryId)) && (filterSubjects.size === 0 || filterSubjects.has(m.subjectId)),
  );
  const sorted = sortRadar(visible, n);
  const { shown, hidden } = store.state.ui.radarAll ? { shown: sorted, hidden: 0 } : limitRadar(sorted, n.date);
  const rows = shown.map((r) => renderRow(r, ctx));
  const list = byId('radar-list');
  list.replaceChildren(...rows);
  setData(list, { state: rows.length ? 'filled' : 'empty' });

  const more = byId('radar-more');
  setVisible(more, hidden > 0);
  setText(more, 'label', `Ver todos (${hidden} más)`);

  const empty = byId('radar-empty');
  setVisible(empty, rows.length === 0);
  setText(empty, 'text', ctx.events.length ? 'Sin resultados' : 'Sin eventos');

  renderGrades(ctx);
}
