// Vista «Ajustes»: lista de secciones (inicio) y subpáginas con botón de volver.
//   #settings[data-subview="home|subjects|schedule|exceptions|categories|gym|appearance|grades|sync|data|diagnostics"]
//   páginas: [data-role="settings-page"][data-page] (solo una sin `hidden`).
// La subpágina abierta se recuerda al cambiar de pestaña (solo durante la sesión); tocar la pestaña Ajustes
// estando en una subpágina vuelve al inicio.

import { buildBackup, snapshotToBackup, validateBackup } from '../lib/backup.js';
import { categoryOf } from '../lib/categories.js';
import { dateOfMs, now, utcStamp } from '../lib/clock.js';
import {
  CLASS_TYPE_LABELS, EMPHASIS_LABELS, EXCEPTION_LABELS, TERM_LABELS, THEME_LABELS,
} from '../lib/constants.js';
import { capitalize, formatShortDate, WEEKDAY_NAMES } from '../lib/dates.js';
import { formatNumber, parseDecimal } from '../lib/format.js';
import { gymStreak, gymWeek, routineDay } from '../lib/gym.js';
import { alarmFromPref, buildICS } from '../lib/ics.js';
import { isValidUrl, validateGymDay } from '../lib/model.js';
import { getPersistence, onPersistence } from '../db/persistence.js';
import { loadLastBackup, saveLastBackup } from '../db/prefs.js';
import { backupInfo, persistenceInfo } from '../lib/storageinfo.js';
import { generateSeed } from '../seed.js';
import { sync } from '../sync/service.js';
import * as store from '../state/store.js';
import { bindChoice, bindSwitch } from '../ui/chips.js';
import { byId, clone, role, roles, setData, setText, setVisible } from '../ui/dom.js';
import { setIcon } from '../ui/icons.js';
import { guarded } from '../ui/guard.js';
import { confirmDialog } from '../ui/sheets.js';
import { shareOrDownload } from '../ui/share.js';
import { showToast } from '../ui/toast.js';
import { sortTemplates } from '../lib/templates.js';
import { entryTitle } from '../lib/trash.js';
import { renderArchive } from './archive.js';
import { renderPeriods } from './periods.js';
import { renderDiagnostics } from './diagnostics.js';
import { openers } from './openers.js';

export const SUBVIEWS = ['home', 'subjects', 'schedule', 'exceptions', 'categories', 'periods', 'templates', 'gym', 'appearance', 'grades', 'sync', 'archive', 'trash', 'data', 'diagnostics'];
const TITLES = {
  home: 'Ajustes',
  subjects: 'Asignaturas',
  schedule: 'Horario',
  exceptions: 'Excepciones',
  categories: 'Categorías',
  gym: 'Gimnasio',
  appearance: 'Apariencia',
  grades: 'Notas',
  templates: 'Plantillas',
  periods: 'Exámenes',
  sync: 'Sincronización',
  archive: 'Archivo',
  trash: 'Papelera',
  data: 'Datos',
  diagnostics: 'Diagnóstico',
};
const SYNC_LABELS = {
  off: 'No', idle: 'Sí', syncing: 'Sincronizando', pending: 'Pendiente', offline: 'Sin conexión', error: 'Error',
};
const EXCEPTION_ICON = { cancel: 'cancelled', move: 'moved', holiday: 'holiday' };

let backupDaysChoice = null;
let alarmChoice = null;
let themeChoice;
let termChoice;
const gymRows = new Map(); // weekday → { row, training } (se crean una vez para no perder el foco al escribir)

const hasAnyData = () =>
  ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'gymRoutine', 'gymLog'].some((k) => store.state[k].length > 0);

/** Carga los datos de ejemplo (pide confirmación si hay datos). Devuelve true si se cargaron. */
export async function loadSampleData(trigger) {
  if (sync.isConnected()) {
    showToast('No con sincronización.', { kind: 'error' });
    return false;
  }
  if (hasAnyData()) {
    const ok = await confirmDialog({
      title: 'Datos de ejemplo',
      message: '¿Reemplazar todo por datos de ejemplo?',
      confirmLabel: 'Reemplazar',
      variant: 'danger',
      trigger,
    });
    if (!ok) return false;
  }
  const { prefs, ...data } = generateSeed(now());
  const patch = { activeTerm: prefs.activeTerm };
  if (!store.state.prefs.gymUrl) patch.gymUrl = prefs.gymUrl;
  const result = await guarded(() => store.replaceData(data, patch), 'No se pudo cargar.');
  if (result.ok) showToast('Cargados.');
  return result.ok;
}

// ---------- Navegación ----------

export function currentSubview() {
  return byId('settings').dataset.subview;
}

export function showSubview(name) {
  if (!SUBVIEWS.includes(name)) return;
  const settings = byId('settings');
  settings.dataset.subview = name;
  for (const page of roles(settings, 'settings-page')) page.hidden = page.dataset.page !== name;
  byId('settings-back').hidden = name === 'home';
  byId('settings-title').textContent = TITLES[name];
  byId('app-scroll').scrollTop = 0;
  if (name === 'diagnostics') renderDiagnostics();
  if (name === 'trash') renderTrash();
  if (name === 'archive') renderArchive();
}

export const resetSettings = () => showSubview('home');

function initNavigation() {
  const home = role(byId('settings'), 'settings-page');
  for (const row of roles(home, 'row')) row.addEventListener('click', () => showSubview(row.dataset.target));
  byId('settings-back').addEventListener('click', () => showSubview('home'));
}

// ---------- Inicio: resúmenes ----------

function renderSummaries(ctx) {
  const home = role(byId('settings'), 'settings-page');
  const trainingDays = store.state.gymRoutine.filter((g) => !g.rest).length;
  const text = {
    subjects: String(ctx.termSubjects.length),
    schedule: `${ctx.blocks.length} + ${ctx.activities.length}`,
    exceptions: String(store.state.exceptions.filter((x) => !x.eventId).length),
    grades: `${formatNumber(store.state.prefs.targets[0])} · ${formatNumber(store.state.prefs.targets[1])}`,
    categories: String(ctx.categories.length),
    templates: String(store.state.templates.length || ''),
    periods: String(store.state.examPeriods.length || ''),
    archive: String(store.state.archives.length || ''),
    trash: trashEntries.length ? String(trashEntries.length) : '',
    gym: trainingDays ? `${trainingDays} días` : '',
    appearance: THEME_LABELS[store.state.prefs.theme] ?? '',
    sync: SYNC_LABELS[document.documentElement.dataset.sync] ?? '',
    data: String(store.state.events.length),
    diagnostics: '',
  };
  for (const row of roles(home, 'row')) setText(row, 'value', text[row.dataset.target] ?? '');
}

/** Para que la vista de sincronización refresque su resumen en el inicio. */
export function renderSettingsSummaries() {
  renderSummaries(store.context());
}

export function initSettings() {
  initNavigation();
  themeChoice = bindChoice(byId('theme-options'), 'theme', { onChange: (v) => store.setPref('theme', v) });
  termChoice = bindChoice(byId('term-options'), 'term', {
    onChange: (v) => {
      store.setUi({ filterSubjects: new Set() });
      store.setPref('activeTerm', v);
    },
  });

  byId('btn-add-subject').addEventListener('click', (e) => openers.subject(null, e.currentTarget));
  byId('btn-add-block').addEventListener('click', (e) => openers.block(null, e.currentTarget));
  byId('btn-add-activity').addEventListener('click', (e) => openers.activity(null, e.currentTarget));
  byId('btn-add-exception').addEventListener('click', (e) => openers.exception(null, e.currentTarget));
  byId('btn-add-holidays').addEventListener('click', (e) => openers.holidays(e.currentTarget));
  byId('btn-add-category').addEventListener('click', (e) => openers.category(null, e.currentTarget));
  initTrash();

  initGymRoutine();
  initGymUrl();
  initTargets();
  initDataButtons();
  onPersistence(() => renderDataStatus());
  showSubview('home');
}

// ---------- Papelera ----------

const KIND_LABELS = {
  subjects: 'Asignatura', blocks: 'Clase', activities: 'Actividad', events: 'Evento', categories: 'Categoría',
  templates: 'Plantilla', examPeriods: 'Exámenes', exceptions: 'Excepción',
};
let trashEntries = [];
let trashSeq = 0;

function initTrash() {
  byId('btn-empty-trash').addEventListener('click', async (event) => {
    if (!trashEntries.length) return;
    const ok = await confirmDialog({
      title: 'Vaciar papelera',
      message: '¿Vaciar la papelera? No se podrá restaurar nada.',
      details: [`${trashEntries.length} elementos`],
      confirmLabel: 'Vaciar',
      variant: 'danger',
      trigger: event.currentTarget,
    });
    if (!ok) return;
    const result = await guarded(() => store.emptyTrash(), 'No se pudo vaciar.');
    if (result.ok) {
      showToast('Vacía.');
      await renderTrash();
    }
  });
}

/** Carga (asíncrono) y pinta la papelera; también refresca el contador del inicio. */
export async function renderTrash() {
  const seq = (trashSeq += 1);
  let entries;
  try {
    entries = await store.loadTrash();
  } catch (error) {
    console.error(error);
    return;
  }
  if (seq !== trashSeq) return; // llegó otra carga más reciente
  trashEntries = entries;
  const home = role(byId('settings'), 'settings-page');
  const row = roles(home, 'row').find((r) => r.dataset.target === 'trash');
  if (row) setText(row, 'value', entries.length ? String(entries.length) : '');
  const ctx = store.context();
  const subjectName = (id) => store.state.subjects.find((s) => s.id === id)?.code ?? '';
  byId('trash-list').replaceChildren(
    ...entries.map((entry) => {
      const r = entry.record;
      const category = entry.store === 'events' || entry.store === 'activities' || entry.store === 'templates'
        ? categoryOf(ctx.categoriesById, r.categoryId)
        : entry.store === 'categories' ? r : null;
      const li = clone('tpl-trash-row');
      setData(li, { kind: entry.store, cat: category?.color, subject: entry.store === 'subjects' ? r.color : null });
      setIcon(role(li, 'icon'), category?.icon ?? '');
      role(li, 'icon').hidden = !category;
      setText(li, 'title', entryTitle(entry, { subjectName }));
      setText(li, 'kind', KIND_LABELS[entry.store]);
      setText(li, 'date', formatShortDate(dateOfMs(entry.deletedAt)));
      setText(li, 'count', `+${entry.members.length}`);
      role(li, 'count').hidden = entry.members.length === 0;
      role(li, 'restore').addEventListener('click', async () => {
        const result = await guarded(() => store.restoreFromTrash(entry), 'No se pudo restaurar.');
        if (!result.ok) return;
        showToast('Restaurado.', { action: { label: 'Deshacer', onClick: async () => { await result.value(); await renderTrash(); } } });
        await renderTrash();
      });
      return li;
    }),
  );
  setVisible(byId('trash-empty'), entries.length === 0);
  setVisible(byId('btn-empty-trash'), entries.length > 0);
}

// ---------- Gimnasio ----------

function initGymRoutine() {
  const list = byId('gym-routine');
  WEEKDAY_NAMES.forEach((dayName, index) => {
    const weekday = index + 1;
    const row = clone('tpl-gym-day');
    setData(row, { weekday });
    setText(row, 'day', capitalize(dayName));
    role(row, 'name').setAttribute('aria-label', `Sesión del ${dayName}`);
    role(row, 'time').setAttribute('aria-label', `Hora del ${dayName}`);
    role(row, 'training').setAttribute('aria-label', `Entreno el ${dayName}`);

    const save = async () => {
      const entry = {
        weekday,
        name: role(row, 'name').value.trim(),
        time: role(row, 'time').value,
        rest: !training.get(), // interruptor «Entreno»: encendido = día de entreno
      };
      const errors = validateGymDay(entry);
      setData(row, { state: errors.length ? 'invalid' : entry.rest ? 'rest' : 'training' });
      if (errors.length) return;
      await guarded(() => store.saveGymDay(entry));
    };
    const training = bindSwitch(role(row, 'training'), { onChange: save });
    for (const name of ['name', 'time']) role(row, name).addEventListener('change', save);
    gymRows.set(weekday, { row, training });
    list.append(row);
  });
}

function renderGymSummary() {
  const ctx = store.context();
  const today = now().date;
  const week = gymWeek(ctx.gymRoutine, ctx.gymDone, today);
  const streak = gymStreak(ctx.gymRoutine, ctx.gymDone, today);
  setData(byId('gym-summary'), { state: week.planned ? 'filled' : 'empty' });
  setText(byId('gym-summary'), 'gym-week', `${week.done}/${week.planned}`);
  setText(byId('gym-summary'), 'gym-streak', String(streak.current));
  setText(byId('gym-summary'), 'gym-best', String(streak.best));
  role(byId('gym-summary'), 'gym-week-days').replaceChildren(
    ...week.days.map((d) => {
      const li = clone('tpl-gym-week-day');
      const state = !d.planned ? 'rest' : d.done ? 'done' : d.future || d.today ? 'pending' : 'missed';
      setData(li, { state, today: d.today ? 'yes' : null });
      setText(li, 'label', WEEKDAY_NAMES[d.weekday - 1].slice(0, 1).toUpperCase());
      return li;
    }),
  );
}

function renderGymRoutine() {
  renderGymSummary();
  for (const [weekday, { row, training }] of gymRows) {
    const entry = routineDay(store.state.gymRoutine, weekday);
    const fields = { name: entry.name, time: entry.time };
    for (const [name, value] of Object.entries(fields)) {
      const input = role(row, name);
      if (document.activeElement !== input) input.value = value;
    }
    training.set(!entry.rest);
    if (row.dataset.state !== 'invalid') setData(row, { state: entry.rest ? 'rest' : 'training' });
  }
}

function initGymUrl() {
  const input = byId('gym-url');
  input.addEventListener('change', () => {
    const value = input.value.trim();
    if (value === '' || isValidUrl(value)) {
      input.removeAttribute('aria-invalid');
      store.setPref('gymUrl', value);
    } else {
      input.setAttribute('aria-invalid', 'true');
      renderGymHint('invalid');
    }
  });
}

function renderGymHint(forced) {
  const hint = byId('gym-url-hint');
  const url = store.state.prefs.gymUrl;
  const state = forced ?? (url ? 'set' : 'unset');
  setData(hint, { state });
  hint.textContent = { set: 'iOS la abre en Safari.', unset: 'Sin URL', invalid: 'URL no válida.' }[state];
}

// ---------- Objetivos ----------

function initTargets() {
  const a = byId('target-a');
  const b = byId('target-b');
  const save = () => {
    const values = [parseDecimal(a.value), parseDecimal(b.value)];
    const valid = values.every((v) => v !== null && v >= 0 && v <= 10);
    a.toggleAttribute('aria-invalid', !valid);
    b.toggleAttribute('aria-invalid', !valid);
    if (valid) store.setPref('targets', values);
  };
  a.addEventListener('change', save);
  b.addEventListener('change', save);
}

// ---------- Datos ----------

function initDataButtons() {
  alarmChoice = bindChoice(byId('alarm-options'), 'alarmMin', { onChange: (v) => store.setPref('alarmMin', Number(v)) });
  backupDaysChoice = bindChoice(byId('backup-days'), 'backupDays', { onChange: (v) => store.setPref('backupDays', Number(v)) });

  byId('btn-export-ics').addEventListener('click', async () => {
    const { events, subjects, categories } = store.state; // todos los cuatrimestres
    if (!events.length) {
      showToast('Sin eventos.', { kind: 'error' });
      return;
    }
    const content = buildICS(events, { subjects, categories, exceptions: store.state.exceptions }, { stamp: utcStamp(), alarmMin: alarmFromPref(store.state.prefs.alarmMin) });
    const result = await shareOrDownload({ filename: `eventos-${now().date}.ics`, mime: 'text/calendar', content });
    if (result !== 'cancelled') showToast(result === 'shared' ? 'Compartido.' : 'Descargado.');
  });

  byId('btn-export-premigration').addEventListener('click', async () => {
    const n = now();
    const backup = preMigrationEntry ? snapshotToBackup(preMigrationEntry, `${n.date}T${n.time}`) : null;
    if (!backup) {
      showToast('Sin copia.', { kind: 'error' });
      return;
    }
    const result = await shareOrDownload({ filename: `previo-v${backup.schemaVersion}-${n.date}.json`, mime: 'application/json', content: `${JSON.stringify(backup, null, 2)}\n` });
    if (result !== 'cancelled') showToast(result === 'shared' ? 'Compartido.' : 'Descargado.');
  });

  byId('btn-export-backup').addEventListener('click', async () => {
    const n = now();
    const backup = buildBackup({ ...store.state, prefs: store.state.prefs }, `${n.date}T${n.time}`);
    const result = await shareOrDownload({
      filename: `backup-${n.date}.json`,
      mime: 'application/json',
      content: JSON.stringify(backup, null, 2),
    });
    if (result !== 'cancelled') {
      saveLastBackup(`${n.date}T${n.time}`);
      renderDataStatus();
      store.setUi({ backupAt: `${n.date}T${n.time}` }); // refresca el aviso de Hoy
      showToast(result === 'shared' ? 'Compartido.' : 'Descargado.');
    }
  });

  const fileInput = byId('input-import-file');
  byId('btn-import-backup').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    await importBackup(file);
  });

  const icsInput = byId('input-import-ics');
  byId('btn-import-ics').addEventListener('click', () => icsInput.click());
  icsInput.addEventListener('change', async () => {
    const file = icsInput.files?.[0];
    icsInput.value = '';
    if (file) await openers.icsImport(file, byId('btn-import-ics'));
  });

  byId('btn-seed').addEventListener('click', (event) => loadSampleData(event.currentTarget));

  byId('btn-clear').addEventListener('click', async (event) => {
    const ok = await confirmDialog({
      title: 'Vaciar datos',
      message: sync.isConnected()
        ? '¿Vaciar todo, también en la nube y en tus otros dispositivos?'
        : '¿Vaciar todos los datos? No se puede deshacer.',
      confirmLabel: 'Vaciar',
      variant: 'danger',
      trigger: event.currentTarget,
    });
    if (!ok) return;
    const result = await guarded(() => store.clearData(), 'No se pudo vaciar.');
    if (result.ok) showToast('Vaciado.');
  });
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    await confirmDialog({ title: 'Archivo no válido', message: 'No es un JSON legible.', confirmLabel: 'Aceptar', variant: 'alert' });
    return;
  }

  const result = validateBackup(parsed);
  if (!result.ok) {
    await confirmDialog({
      title: 'Backup no válido',
      message: 'No se importó nada.',
      details: result.errors,
      confirmLabel: 'Aceptar',
      variant: 'alert',
    });
    return;
  }

  const c = result.counts;
  const ok = await confirmDialog({
    title: 'Importar backup',
    message: '¿Reemplazar todos los datos por los del archivo?',
    details: [
      `${c.subjects} asignaturas`,
      `${c.blocks} clases · ${c.activities} actividades`,
      `${c.events} eventos · ${c.categories} categorías`,
      `${c.exceptions} excepciones`,
      ...(result.migrated ? ['Formato antiguo: se convierte al actual.'] : []),
      ...(sync.isConnected() ? ['Se propaga a la nube.'] : []),
    ],
    confirmLabel: 'Reemplazar',
    variant: 'danger',
  });
  if (!ok) return;
  const { prefs, ...data } = result.data;
  const imported = await guarded(() => store.replaceData(data, prefs), 'No se pudo importar.');
  if (imported.ok) showToast('Importado.');
}

// ---------- Render ----------

function renderSubjects(ctx) {
  const list = byId('subjects-list');
  list.replaceChildren(
    ...[...ctx.termSubjects]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => {
        const row = clone('tpl-subject-row');
        setData(row, { subject: s.color, term: s.term });
        setText(row, 'name', s.name);
        setText(row, 'code', s.code);
        setText(row, 'term', TERM_LABELS[s.term]);
        setText(row, 'teacher', s.teacher);
        role(row, 'teacher').hidden = !s.teacher;
        role(row, 'open').addEventListener('click', (e) => openers.subject(s, e.currentTarget));
        return row;
      }),
  );
  setVisible(byId('subjects-empty'), ctx.termSubjects.length === 0);
}

function renderSchedule(ctx) {
  const editor = byId('schedule-editor');
  const days = WEEKDAY_NAMES.map((dayName, index) => {
    const weekday = index + 1;
    const blocks = ctx.blocks.filter((b) => b.weekday === weekday);
    const activities = ctx.activities.filter((a) => a.weekdays.includes(weekday));
    const entries = [
      ...blocks.map((b) => ({ start: b.start, node: classRow(b, ctx) })),
      ...activities.map((a) => ({ start: a.start, node: activityRow(a, ctx) })),
    ].sort((a, b) => a.start.localeCompare(b.start));

    const section = clone('tpl-schedule-day');
    setData(section, { weekday, state: entries.length ? 'filled' : 'empty' });
    setText(section, 'title', capitalize(dayName));
    role(section, 'empty').hidden = entries.length > 0;
    role(section, 'list').replaceChildren(...entries.map((e) => e.node));
    return section;
  });
  editor.replaceChildren(...days);
}

function classRow(b, ctx) {
  const subject = ctx.subjectsById.get(b.subjectId);
  const row = clone('tpl-block-row');
  setData(row, { subject: subject?.color, type: b.type });
  setText(row, 'start', b.start);
  setText(row, 'end', b.end);
  setText(row, 'title', subject?.name ?? 'Clase');
  setText(row, 'type', CLASS_TYPE_LABELS[b.type]);
  setText(row, 'room', b.room);
  role(row, 'room').hidden = !b.room;
  role(row, 'open').addEventListener('click', (e) => openers.block(b, e.currentTarget));
  return row;
}

function activityRow(a, ctx) {
  const category = categoryOf(ctx.categoriesById, a.categoryId);
  const row = clone('tpl-activity-row');
  setData(row, { cat: category.color, emphasis: category.emphasis });
  setIcon(role(row, 'icon'), category.icon);
  setText(row, 'start', a.start);
  setText(row, 'end', a.end);
  setText(row, 'title', a.title);
  setText(row, 'type', category.name);
  setText(row, 'room', a.room);
  role(row, 'room').hidden = !a.room;
  role(row, 'open').addEventListener('click', (e) => openers.activity(a, e.currentTarget));
  return row;
}

function renderExceptions(ctx) {
  const today = now().date;
  const blockIds = new Set(ctx.blocks.map((b) => b.id));
  const activityIds = new Set(ctx.activities.map((a) => a.id));
  const visible = store.state.exceptions.filter((x) => x.kind === 'holiday' || blockIds.has(x.blockId) || activityIds.has(x.activityId));
  const upcoming = visible.filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = visible.filter((x) => x.date < today).sort((a, b) => b.date.localeCompare(a.date));

  byId('exceptions-list').replaceChildren(
    ...[...upcoming, ...past].map((x) => {
      const row = clone('tpl-exception-row');
      setData(row, { kind: x.kind, past: x.date < today });
      setIcon(role(row, 'icon'), EXCEPTION_ICON[x.kind]);
      setText(row, 'date', formatShortDate(x.date));
      setText(row, 'kind', EXCEPTION_LABELS[x.kind]);

      let detail = x.label;
      if (x.kind !== 'holiday') {
        const block = x.blockId ? store.state.blocks.find((b) => b.id === x.blockId) : null;
        const activity = x.activityId ? store.state.activities.find((a) => a.id === x.activityId) : null;
        const name = block ? ctx.subjectsById.get(block.subjectId)?.code : activity?.title;
        const original = block ?? activity;
        const changes = [x.room, x.start && x.end ? `${x.start}–${x.end}` : x.start || x.end].filter(Boolean).join(' · ');
        detail = [name, original && `${original.start}–${original.end}`, changes && `→ ${changes}`].filter(Boolean).join(' · ');
      }
      setText(row, 'detail', detail);
      role(row, 'open').addEventListener('click', (e) => openers.exception(x, e.currentTarget));
      return row;
    }),
  );
  setVisible(byId('exceptions-empty'), visible.length === 0);
}

function renderCategories(ctx) {
  const usage = new Map();
  for (const m of store.state.events) usage.set(m.categoryId, (usage.get(m.categoryId) ?? 0) + 1);
  for (const a of store.state.activities) usage.set(a.categoryId, (usage.get(a.categoryId) ?? 0) + 1);

  byId('categories-list').replaceChildren(
    ...ctx.categories.map((c) => {
      const row = clone('tpl-category-row');
      setData(row, { cat: c.color, emphasis: c.emphasis, graded: c.graded });
      setIcon(role(row, 'icon'), c.icon);
      setText(row, 'name', c.name);
      setText(row, 'summary', [EMPHASIS_LABELS[c.emphasis], c.graded ? 'Con nota' : null, String(usage.get(c.id) ?? 0)].filter(Boolean).join(' · '));
      role(row, 'open').addEventListener('click', (e) => openers.category(c, e.currentTarget));
      return row;
    }),
  );
  setVisible(byId('categories-empty'), ctx.categories.length === 0);
}

function renderTemplates(ctx) {
  const list = sortTemplates(store.state.templates);
  byId('templates-list').replaceChildren(
    ...list.map((t) => {
      const category = categoryOf(ctx.categoriesById, t.categoryId);
      const row = clone('tpl-template-row');
      setData(row, { cat: category.color });
      setIcon(role(row, 'icon'), category.icon);
      setText(row, 'title', t.title);
      setText(row, 'summary', [category.name, t.time ? (t.endTime ? `${t.time}–${t.endTime}` : t.time) : null, t.place || null].filter(Boolean).join(' · '));
      role(row, 'remove').addEventListener('click', async () => {
        const result = await guarded(() => store.deleteTemplate(t.id), 'No se pudo eliminar.');
        if (result.ok) showToast('Eliminada.', { action: { label: 'Deshacer', onClick: result.value } });
      });
      return row;
    }),
  );
  setVisible(byId('templates-empty'), list.length === 0);
}

/** «Almacenamiento» (persistencia concedida o no) y «Última copia» en Ajustes → Datos. */
let preMigrationEntry = null;

/** Muestra «Copia previa» solo si queda una copia anterior a una migración (se conserva hasta la siguiente sync correcta). */
async function renderPreMigration() {
  const [latest] = await store.loadPreMigrationBackups();
  preMigrationEntry = latest ?? null;
  byId('btn-export-premigration').hidden = !preMigrationEntry;
}

function renderDataStatus() {
  renderPreMigration();
  const storage = persistenceInfo(getPersistence());
  const storageEl = byId('storage-state');
  storageEl.dataset.state = storage.state;
  storageEl.textContent = storage.label;
  const backup = backupInfo(loadLastBackup(), now().date, store.state.prefs.backupDays);
  const backupEl = byId('last-backup');
  backupEl.dataset.state = backup.state;
  backupEl.textContent = backup.label;
}

export function renderSettings() {
  const ctx = store.context();
  renderDataStatus();
  const { prefs } = store.state;

  backupDaysChoice?.set(String(prefs.backupDays));
  alarmChoice?.set(String(prefs.alarmMin));
  themeChoice.set(prefs.theme);
  termChoice.set(prefs.activeTerm);
  renderSummaries(ctx);
  renderSubjects(ctx);
  renderSchedule(ctx);
  renderExceptions(ctx);
  renderCategories(ctx);
  renderTemplates(ctx);
  renderPeriods();
  renderGymRoutine();
  renderTrash();
  renderArchive();

  const urlInput = byId('gym-url');
  if (document.activeElement !== urlInput) {
    urlInput.value = prefs.gymUrl;
    urlInput.removeAttribute('aria-invalid');
  }
  if (urlInput.getAttribute('aria-invalid') !== 'true') renderGymHint();

  for (const [id, index] of [['target-a', 0], ['target-b', 1]]) {
    const input = byId(id);
    if (document.activeElement !== input) {
      input.value = formatNumber(prefs.targets[index]);
      input.removeAttribute('aria-invalid');
    }
  }
  if (currentSubview() === 'diagnostics') renderDiagnostics();
}
