// Vista «Próximos» (id técnico: radar): eventos por urgencia, filtros por categoría y asignatura,
// cambio rápido de estado y calculadora de notas (solo con eventos de categorías con nota y asignatura).

import { categoryOf, gradedEvents } from '../lib/categories.js';
import { STATUSES, STATUS_LABELS } from '../lib/constants.js';
import { now } from '../lib/clock.js';
import { formatShortDate } from '../lib/dates.js';
import { formatNumber } from '../lib/format.js';
import { attendanceLevel, percent, termSummary } from '../lib/charts.js';
import { subjectGrade } from '../lib/grades.js';
import { attendanceTotals, gradeEvolution } from '../lib/stats.js';
import { radarInstances, undatedEvents } from '../lib/events.js';
import { bindChoice } from '../ui/chips.js';
import { renderRing, renderSparkline, renderWeightBar } from '../ui/charts.js';
import { limitRadar, sortRadar } from '../lib/urgency.js';
import * as store from '../state/store.js';
import { byId, clone, role, roles, setData, setText, setVar, setVisible } from '../ui/dom.js';
import { STATUS_ICON, catAttrs } from '../ui/daylist.js';
import { guarded } from '../ui/guard.js';
import { setIcon } from '../ui/icons.js';
import { showToast } from '../ui/toast.js';
import { bindEventActions } from '../ui/eventactions.js';
import { isRegular } from '../ui/layout.js';
import { setEmptyAction } from '../ui/emptystates.js';
import { openers } from './openers.js';
import { showEventDetail } from './detail.js';

export function initRadar() {
  const scope = bindChoice(byId('radar-scope'), 'radarScope', { onChange: (value) => store.setUi({ radarScope: value }) });
  scope.set(store.state.ui.radarScope);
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
  const dated = Boolean(m.date);
  setText(row, 'date', dated ? formatShortDate(m.date) : '');
  role(row, 'date').hidden = !dated;
  setData(row, { repeat: m.occurrence?.recurring ? 'yes' : null, span: m.endDate && m.endDate > m.date ? 'multi' : null });
  role(row, 'countdown').hidden = !dated;
  setText(row, 'until', m.endDate && m.endDate > m.date ? formatShortDate(m.endDate) : '');
  role(row, 'until').hidden = !(m.endDate && m.endDate > m.date);
  role(row, 'repeat-mark').hidden = !m.occurrence?.recurring;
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

  bindEventActions(row, m);
  role(row, 'open').addEventListener('click', (event) => {
    // En escritorio el evento se muestra en el panel de detalle (con «Editar»); en móvil se abre el editor.
    if (isRegular()) showEventDetail(m);
    else openers.event(m, event.currentTarget);
  });

  const statusBtn = role(row, 'status-btn');
  const nextStatus = STATUSES[(STATUSES.indexOf(m.status) + 1) % STATUSES.length];
  setIcon(role(row, 'status-icon'), STATUS_ICON[m.status]);
  setText(row, 'status-label', STATUS_LABELS[m.status]);
  statusBtn.setAttribute('aria-label', `${STATUS_LABELS[m.status]}. Pasar a ${STATUS_LABELS[nextStatus]}`);
  statusBtn.addEventListener('click', async () => {
    const result = await guarded(() => store.setEventStatus(m.id, nextStatus, m.occurrence?.baseDate ?? null));
    if (result.ok) showToast(`${STATUS_LABELS[nextStatus]}.`, { action: { label: 'Deshacer', onClick: result.value } });
  });
  return row;
}

function renderGrades(ctx) {
  const graded = gradedEvents(ctx.events.filter((e) => e.date), ctx.categories);
  const cards = [];
  const rows = [];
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
    renderRing(role(card, 'ring'), { pct: percent(g.accumulated, 10), label: `Acumulada ${formatNumber(g.accumulated)} de 10`, state: g.state });
    renderWeightBar(role(card, 'bar'), list, `Pesos: evaluado ${formatNumber(g.gradedWeight)} %`);
    const evolution = gradeEvolution(list);
    const evolutionEl = role(card, 'evolution');
    evolutionEl.hidden = evolution.length < 2;
    if (evolution.length >= 2) renderSparkline(evolutionEl, evolution, `Evolución: ${evolution.map((p) => formatNumber(p.grade)).join(', ')}`);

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
    rows.push(g);
  }
  byId('grades-list').replaceChildren(...cards);
  renderTermSummary(rows);
  const attendance = renderAttendance(ctx);
  // El bloque solo existe si hay algo que enseñar (notas o asistencia).
  setVisible(byId('grades-section'), cards.length > 0 || attendance > 0);
}

function renderTermSummary(rows) {
  const box = byId('grades-summary');
  const summary = termSummary(rows);
  setVisible(box, rows.length > 0);
  setData(box, { state: rows.length ? 'filled' : 'empty' });
  setText(box, 'average', summary.average === null ? '—' : formatNumber(Math.round(summary.average * 100) / 100));
  setText(box, 'passed', String(summary.passed));
  setText(box, 'open', String(summary.open));
  setText(box, 'risk', String(summary.risk));
  renderRing(role(box, 'ring'), {
    pct: summary.average === null ? 0 : percent(summary.average, 10),
    label: summary.average === null ? 'Sin media' : `Media ${formatNumber(Math.round(summary.average * 100) / 100)} de 10`,
  });
}

/** Tarjetas de asistencia de las asignaturas del cuatrimestre con alguna marca. Devuelve cuántas pinta. */
function renderAttendance(ctx) {
  const totals = new Map(attendanceTotals(store.state.attendance).map((t) => [t.subjectId, t]));
  const cards = [];
  for (const subject of ctx.termSubjects) {
    const t = totals.get(subject.id);
    if (!t || t.attended + t.absent === 0) continue;
    const rate = t.attended / (t.attended + t.absent);
    const card = clone('tpl-attendance-card');
    setData(card, { subject: subject.color, level: attendanceLevel(rate) });
    setText(card, 'title', subject.name);
    setText(card, 'code', subject.code);
    setText(card, 'attended', String(t.attended));
    setText(card, 'absent', String(t.absent));
    setText(card, 'rate', `${Math.round(rate * 100)} %`);
    renderRing(role(card, 'ring'), { pct: Math.round(rate * 100), label: `Asistencia ${Math.round(rate * 100)} %`, state: attendanceLevel(rate) });
    cards.push(card);
  }
  byId('attendance-list').replaceChildren(...cards);
  setVisible(byId('attendance-title'), cards.length > 0);
  return cards.length;
}

export function renderRadar() {
  const n = now();
  const ctx = store.context();
  const { filterCategories } = store.state.ui;
  // Ignora filtros que ya no existen (asignatura de otro cuatrimestre o categoría borrada).
  const filterSubjects = new Set([...store.state.ui.filterSubjects].filter((id) => ctx.termSubjects.some((s) => s.id === id)));

  renderFilters(ctx);

  const scope = store.state.ui.radarScope;
  const inbox = undatedEvents(ctx.events);
  const inboxCount = role(byId('radar-scope'), 'inbox-count');
  inboxCount.textContent = String(inbox.filter((e) => e.status !== 'done').length);
  inboxCount.hidden = inbox.every((e) => e.status === 'done');
  bindScopeState(scope);
  setData(byId('panel-radar'), { scope });
  if (scope === 'inbox') {
    const rows = inbox
      .filter((m) => (filterCategories.size === 0 || filterCategories.has(m.categoryId)) && (filterSubjects.size === 0 || filterSubjects.has(m.subjectId)))
      .map((m) => renderRow({ event: m, urgency: m.status === 'done' ? 'done' : 'later', text: '' }, ctx));
    byId('radar-list').replaceChildren(...rows);
    setData(byId('radar-list'), { state: rows.length ? 'filled' : 'empty' });
    setVisible(byId('radar-more'), false);
    setVisible(byId('radar-empty'), rows.length === 0);
    setText(byId('radar-empty'), 'text', 'Vacía');
    setEmptyAction(byId('radar-empty'), 'create', 'Nuevo');
    byId('grades-section').hidden = true;
    return;
  }
  const dated = radarInstances(ctx.events, ctx.exceptions, n.date);
  const visible = dated.filter(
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
  setText(empty, 'text', dated.length ? 'Sin resultados' : 'Sin eventos');
  if (dated.length) setEmptyAction(empty, 'clear-filters', 'Quitar filtros');
  else setEmptyAction(empty, 'create', 'Nuevo');

  renderGrades(ctx);
}

/** Refleja el ámbito activo en los botones del selector (por si otro código cambió `ui.radarScope`). */
function bindScopeState(scope) {
  for (const chip of roles(byId('radar-scope'), 'chip')) {
    chip.setAttribute('aria-checked', String(chip.dataset.value === scope));
  }
}
