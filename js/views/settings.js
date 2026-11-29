// Vista «Ajustes»: asignaturas, horario, excepciones, gimnasio, tema, cuatrimestre, objetivos y datos.

import { buildBackup, validateBackup } from '../lib/backup.js';
import { now, utcStamp } from '../lib/clock.js';
import {
  CLASS_TYPE_LABELS, EXCEPTION_LABELS, TERM_LABELS,
} from '../lib/constants.js';
import { capitalize, formatShortDate, WEEKDAY_NAMES } from '../lib/dates.js';
import { formatNumber, parseDecimal } from '../lib/format.js';
import { routineDay } from '../lib/gym.js';
import { buildICS } from '../lib/ics.js';
import { isValidUrl, validateGymDay } from '../lib/model.js';
import { generateSeed } from '../seed.js';
import { sync } from '../sync/service.js';
import * as store from '../state/store.js';
import { bindChoice } from '../ui/chips.js';
import { byId, clone, role, setData, setText, setVisible } from '../ui/dom.js';
import { setIcon } from '../ui/icons.js';
import { confirmDialog } from '../ui/sheets.js';
import { shareOrDownload } from '../ui/share.js';
import { showToast } from '../ui/toast.js';
import { openers } from './openers.js';

const EXCEPTION_ICON = { cancel: 'cancelled', move: 'moved', holiday: 'holiday' };

let themeChoice;
let termChoice;
const gymRows = new Map(); // weekday → fila (se crean una vez para no perder el foco al escribir)

const hasAnyData = () =>
  ['subjects', 'blocks', 'exceptions', 'milestones', 'gymRoutine', 'gymLog'].some((k) => store.state[k].length > 0);

export function initSettings() {
  themeChoice = bindChoice(byId('theme-options'), 'theme', { onChange: (v) => store.setPref('theme', v) });
  termChoice = bindChoice(byId('term-options'), 'term', {
    onChange: (v) => {
      store.setUi({ filterSubjects: new Set() });
      store.setPref('activeTerm', v);
    },
  });

  byId('btn-add-subject').addEventListener('click', (e) => openers.subject(null, e.currentTarget));
  byId('btn-add-block').addEventListener('click', (e) => openers.block(null, e.currentTarget));
  byId('btn-add-exception').addEventListener('click', (e) => openers.exception(null, e.currentTarget));

  initGymRoutine();
  initGymUrl();
  initTargets();
  initDataButtons();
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
    role(row, 'rest').setAttribute('aria-label', `Descanso el ${dayName}`);

    const save = async () => {
      const entry = {
        weekday,
        name: role(row, 'name').value.trim(),
        time: role(row, 'time').value,
        rest: role(row, 'rest').checked,
      };
      const errors = validateGymDay(entry);
      setData(row, { state: errors.length ? 'invalid' : entry.rest ? 'rest' : 'training' });
      if (errors.length) return;
      await store.saveGymDay(entry);
    };
    for (const name of ['name', 'time', 'rest']) role(row, name).addEventListener('change', save);
    gymRows.set(weekday, row);
    list.append(row);
  });
}

function renderGymRoutine() {
  for (const [weekday, row] of gymRows) {
    const entry = routineDay(store.state.gymRoutine, weekday);
    const fields = { name: entry.name, time: entry.time };
    for (const [name, value] of Object.entries(fields)) {
      const input = role(row, name);
      if (document.activeElement !== input) input.value = value;
    }
    role(row, 'rest').checked = entry.rest;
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
  hint.textContent = {
    set: 'iOS abrirá la URL en una hoja de Safari; no puede lanzar otra PWA instalada.',
    unset: 'Sin URL configurada: el botón «Abrir Gym App» queda desactivado.',
    invalid: 'La URL no es válida (debe empezar por http:// o https://).',
  }[state];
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
  byId('btn-export-ics').addEventListener('click', async () => {
    const { milestones, subjects } = store.state; // todos los cuatrimestres
    if (!milestones.length) {
      showToast('No hay hitos que exportar.', { kind: 'error' });
      return;
    }
    const content = buildICS(milestones, subjects, { stamp: utcStamp() });
    const result = await shareOrDownload({ filename: `hitos-${now().date}.ics`, mime: 'text/calendar', content });
    if (result !== 'cancelled') showToast(result === 'shared' ? 'Calendario compartido.' : 'Calendario descargado.');
  });

  byId('btn-export-backup').addEventListener('click', async () => {
    const n = now();
    const backup = buildBackup({ ...store.state, prefs: store.state.prefs }, `${n.date}T${n.time}`);
    const result = await shareOrDownload({
      filename: `backup-${n.date}.json`,
      mime: 'application/json',
      content: JSON.stringify(backup, null, 2),
    });
    if (result !== 'cancelled') showToast(result === 'shared' ? 'Backup compartido.' : 'Backup descargado.');
  });

  const fileInput = byId('input-import-file');
  byId('btn-import-backup').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    await importBackup(file);
  });

  byId('btn-seed').addEventListener('click', async (event) => {
    if (sync.isConnected()) {
      showToast('No disponible con la sincronización conectada.', { kind: 'error' });
      return;
    }
    if (hasAnyData()) {
      const ok = await confirmDialog({
        title: 'Cargar datos de ejemplo',
        message: 'Se reemplazarán todos los datos actuales por datos de ejemplo.',
        confirmLabel: 'Reemplazar',
        variant: 'danger',
        trigger: event.currentTarget,
      });
      if (!ok) return;
    }
    const { prefs, ...data } = generateSeed(now());
    const patch = { activeTerm: prefs.activeTerm };
    if (!store.state.prefs.gymUrl) patch.gymUrl = prefs.gymUrl;
    await store.replaceData(data, patch);
    showToast('Datos de ejemplo cargados.');
  });

  byId('btn-clear').addEventListener('click', async (event) => {
    const ok = await confirmDialog({
      title: 'Vaciar datos',
      message: sync.isConnected()
        ? 'Se borrarán asignaturas, horario, excepciones, hitos, registros de gimnasio y la URL de la app de gimnasio, TAMBIÉN EN LA NUBE y en tus otros dispositivos. El historial del repositorio privado conserva la copia anterior.'
        : 'Se borrarán asignaturas, horario, excepciones, hitos y registros de gimnasio, y la URL de la app de gimnasio. Esta acción no se puede deshacer.',
      confirmLabel: 'Vaciar',
      variant: 'danger',
      trigger: event.currentTarget,
    });
    if (!ok) return;
    await store.clearData();
    showToast('Datos vaciados.');
  });
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    await confirmDialog({
      title: 'Archivo no válido',
      message: 'El archivo no es un JSON legible.',
      confirmLabel: 'Entendido',
      variant: 'alert',
    });
    return;
  }

  const result = validateBackup(parsed);
  if (!result.ok) {
    await confirmDialog({
      title: 'Backup no válido',
      message: 'No se ha importado nada. Problemas encontrados:',
      details: result.errors,
      confirmLabel: 'Entendido',
      variant: 'alert',
    });
    return;
  }

  const c = result.counts;
  const ok = await confirmDialog({
    title: 'Importar backup',
    message: 'Se reemplazarán TODOS los datos actuales por los del archivo.',
    details: [
      `${c.subjects} asignaturas`,
      `${c.blocks} bloques de horario`,
      `${c.exceptions} excepciones`,
      `${c.milestones} hitos`,
      `${c.gymLog} días de gimnasio completados`,
      ...(sync.isConnected() ? ['El cambio se propagará a la nube y a tus otros dispositivos.'] : []),
    ],
    confirmLabel: 'Reemplazar',
    variant: 'danger',
  });
  if (!ok) return;
  const { prefs, ...data } = result.data;
  await store.replaceData(data, prefs);
  showToast('Backup importado.');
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
    const blocks = ctx.blocks.filter((b) => b.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start));
    const section = clone('tpl-schedule-day');
    setData(section, { weekday, state: blocks.length ? 'filled' : 'empty' });
    setText(section, 'title', capitalize(dayName));
    role(section, 'empty').hidden = blocks.length > 0;
    role(section, 'list').replaceChildren(
      ...blocks.map((b) => {
        const subject = ctx.subjectsById.get(b.subjectId);
        const row = clone('tpl-block-row');
        setData(row, { subject: subject?.color, type: b.type });
        setText(row, 'start', b.start);
        setText(row, 'end', b.end);
        setText(row, 'title', subject?.name ?? 'Asignatura');
        setText(row, 'type', CLASS_TYPE_LABELS[b.type]);
        setText(row, 'room', b.room);
        role(row, 'room').hidden = !b.room;
        role(row, 'open').addEventListener('click', (e) => openers.block(b, e.currentTarget));
        return row;
      }),
    );
    return section;
  });
  editor.replaceChildren(...days);
}

function renderExceptions(ctx) {
  const today = now().date;
  const blockIds = new Set(ctx.blocks.map((b) => b.id));
  const visible = store.state.exceptions.filter((x) => x.kind === 'holiday' || blockIds.has(x.blockId));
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
        const block = store.state.blocks.find((b) => b.id === x.blockId);
        const subject = block && ctx.subjectsById.get(block.subjectId);
        const changes = [x.room, x.start && x.end ? `${x.start}–${x.end}` : x.start || x.end].filter(Boolean).join(' · ');
        detail = [subject?.code, block && `${block.start}–${block.end}`, changes && `→ ${changes}`].filter(Boolean).join(' · ');
      }
      setText(row, 'detail', detail);
      role(row, 'open').addEventListener('click', (e) => openers.exception(x, e.currentTarget));
      return row;
    }),
  );
  setVisible(byId('exceptions-empty'), visible.length === 0);
}

export function renderSettings() {
  const ctx = store.context();
  const { prefs } = store.state;

  themeChoice.set(prefs.theme);
  termChoice.set(prefs.activeTerm);
  renderSubjects(ctx);
  renderSchedule(ctx);
  renderExceptions(ctx);
  renderGymRoutine();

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
}
