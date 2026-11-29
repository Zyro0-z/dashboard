// Archivo de histórico (Ajustes → Archivo): archivar un cuatrimestre o el histórico anterior a una fecha, ver los archivos,
// restaurarlos o eliminarlos. Lógica en lib/archive.js; almacenamiento y sync en db/repo.js y sync/engine.js.

import { TERMS, TERM_LABELS } from '../lib/constants.js';
import { cutoffOptions, dayBefore } from '../lib/archive.js';
import { now } from '../lib/clock.js';
import { formatShortDate } from '../lib/dates.js';
import * as store from '../state/store.js';
import { bindChoice, chipList } from '../ui/chips.js';
import { byId, clone, role, setData, setText, setVisible } from '../ui/dom.js';
import { attempt, guarded } from '../ui/guard.js';
import { closeSheet, confirmDialog, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

const COUNT_LABELS = {
  subjects: 'Asignaturas', blocks: 'Clases', exceptions: 'Excepciones', events: 'Eventos', gymLog: 'Gimnasio', attendance: 'Asistencia', examPeriods: 'Exámenes',
};
const kb = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function initArchive() {
  const sheet = byId('sheet-archive');
  const confirmButton = role(sheet, 'confirm');
  const scope = bindChoice(sheet, 'archiveScope', { onChange: () => render() });
  const terms = chipList(byId('arc-terms'), { onChange: () => render() });
  const cutoffs = chipList(byId('arc-cutoffs'), { onChange: () => render() });
  let preview = null;

  const spec = () => (scope.get() === 'before' ? { scope: 'before', before: cutoffs.get() } : { scope: 'term', term: terms.get() });

  function render() {
    const before = scope.get() === 'before';
    setVisible(role(sheet, 'archive-term-field'), !before);
    setVisible(role(sheet, 'archive-before-field'), before);
    const current = spec();
    preview = (before ? current.before : current.term) ? store.previewArchive(current) : null;
    const counts = preview ? Object.entries(preview.counts).filter(([, n]) => n > 0) : [];
    role(sheet, 'archive-counts').replaceChildren(
      ...counts.map(([kind, n]) => {
        const row = clone('tpl-archive-count');
        setData(row, { kind });
        setText(row, 'label', COUNT_LABELS[kind]);
        setText(row, 'value', String(n));
        return row;
      }),
    );
    setText(sheet, 'archive-label', preview ? preview.label : '');
    const error = role(sheet, 'error');
    error.hidden = !preview || preview.fits;
    if (preview && !preview.fits) error.textContent = 'Demasiado grande. Elige un periodo menor.';
    confirmButton.disabled = !preview || preview.total === 0 || !preview.fits;
  }

  confirmButton.addEventListener('click', async () => {
    if (!preview || preview.total === 0) return;
    const result = await attempt(sheet, () => store.archiveSelection(spec()), 'No se pudo archivar.');
    if (!result.ok) return;
    closeSheet('sheet-archive');
    showToast(`${result.value.count} archivados.`);
  });
  role(sheet, 'cancel').addEventListener('click', () => closeSheet('sheet-archive'));

  byId('btn-add-archive').addEventListener('click', (event) => {
    const options = cutoffOptions(store.state, now().date);
    terms.render(TERMS.map((t) => ({ value: t, label: TERM_LABELS[t] })), store.state.prefs.activeTerm);
    cutoffs.render(options.map((d) => ({ value: d, label: formatShortDate(dayBefore(d)) })), options[0] ?? null);
    scope.set('term');
    render();
    openSheet('sheet-archive', { trigger: event.currentTarget });
  });
}

/** Lista de archivos. `bodies` = ids con contenido en este dispositivo (async, lo aporta el llamador). */
export async function renderArchive() {
  const list = [...store.state.archives].sort((a, b) => b.createdAt - a.createdAt);
  const bodies = new Set((await store.archiveBodyIds()));
  byId('archive-list').replaceChildren(
    ...list.map((a) => {
      const row = clone('tpl-archive-row');
      const local = bodies.has(a.id);
      setData(row, { scope: a.scope, content: local ? 'local' : 'cloud' });
      setText(row, 'title', a.label);
      setText(row, 'summary', Object.entries(a.counts).filter(([, n]) => n > 0).map(([k, n]) => `${COUNT_LABELS[k]} ${n}`).join(' · '));
      setText(row, 'size', kb(a.bytes));
      const restore = role(row, 'restore');
      restore.disabled = !local;
      restore.addEventListener('click', async () => {
        const result = await guarded(() => store.unarchive(a.id), 'No se pudo restaurar.');
        if (result.ok) showToast(`${result.value} restaurados.`);
        await renderArchive();
      });
      role(row, 'remove').addEventListener('click', async (event) => {
        const ok = await confirmDialog({
          title: 'Eliminar archivo',
          message: `¿Eliminar «${a.label}»? No se podrá restaurar.`,
          confirmLabel: 'Eliminar',
          variant: 'danger',
          trigger: event.currentTarget,
        });
        if (!ok) return;
        const result = await guarded(() => store.removeArchive(a.id), 'No se pudo eliminar.');
        if (result.ok) showToast('Eliminado.');
        await renderArchive();
      });
      return row;
    }),
  );
  setVisible(byId('archive-empty'), list.length === 0);
}
