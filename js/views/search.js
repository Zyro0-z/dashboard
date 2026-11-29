// Búsqueda global (sheet): campo de texto + resultados agrupados por orden de relevancia (lib/search.js).
// Al elegir un resultado se abre su editor ENCIMA del sheet, de modo que al cerrarlo se vuelve a los resultados.

import { now } from '../lib/clock.js';
import { formatShortDate } from '../lib/dates.js';
import { MIN_QUERY, searchAll } from '../lib/search.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText } from '../ui/dom.js';
import { catAttrs } from '../ui/daylist.js';
import { setIcon } from '../ui/icons.js';
import { closeSheet, openSheet } from '../ui/sheets.js';
import { openers } from './openers.js';

const KIND_ICON = { event: 'category', class: 'class', activity: 'activity', subject: 'subject' };

/** Fragmentos del título {text, mark}: lo marcado se pinta como <mark> desde la plantilla, sin innerHTML. */
export function titleParts(title, marks) {
  const parts = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a > at) parts.push({ text: title.slice(at, a), mark: false });
    parts.push({ text: title.slice(a, b), mark: true });
    at = b;
  }
  if (at < title.length) parts.push({ text: title.slice(at), mark: false });
  return parts;
}

export function initSearch() {
  const sheet = byId('sheet-search');
  const input = byId('search-input');
  const list = byId('search-results');
  let shown = [];

  function open(result, trigger) {
    const { ref } = result;
    if (result.kind === 'event') openers.event(ref, trigger);
    else if (result.kind === 'subject') openers.subject(ref, trigger);
    else if (result.kind === 'class') openers.block(ref, trigger, { weekday: ref.weekday });
    else openers.activity(ref, trigger, { weekday: ref.weekdays?.[0] });
  }

  function render() {
    const query = input.value;
    const results = query.trim().length >= MIN_QUERY
      ? searchAll(query, {
        events: store.state.events, blocks: store.state.blocks, activities: store.state.activities,
        subjects: store.state.subjects, categories: store.state.categories,
      }, { today: now().date })
      : [];
    shown = results;
    const state = query.trim().length < MIN_QUERY ? 'idle' : results.length ? 'results' : 'empty';
    setData(sheet, { result: state });
    setText(sheet, 'search-count', String(results.length));
    list.replaceChildren(
      ...results.map((r) => {
        const li = clone('tpl-search-row');
        const category = r.kind === 'event' || r.kind === 'activity' ? store.state.categories.find((c) => c.id === r.ref.categoryId) : null;
        setData(li, { kind: r.kind, ...(category ? catAttrs(category) : {}) });
        setIcon(role(li, 'icon'), KIND_ICON[r.kind]);
        const title = role(li, 'title');
        title.replaceChildren(...titleParts(r.title, r.marks).map((p) => {
          const node = clone('tpl-search-part');
          setData(node, { mark: p.mark ? 'yes' : 'no' });
          node.textContent = p.text;
          return node;
        }));
        setText(li, 'meta', r.subtitle);
        setText(li, 'date', r.date ? formatShortDate(r.date) : '');
        role(li, 'open').addEventListener('click', (e) => open(r, e.currentTarget));
        return li;
      }),
    );
  }

  role(sheet, 'cancel').addEventListener('click', () => closeSheet('sheet-search'));
  input.addEventListener('input', render);
  role(sheet, 'clear').addEventListener('click', () => {
    input.value = '';
    render();
    input.focus({ preventScroll: true });
  });
  store.subscribe(() => {
    if (!sheet.hidden) render(); // un cambio hecho desde un editor se refleja al volver
  });

  byId('btn-search').addEventListener('click', (e) => {
    input.value = '';
    render();
    openSheet('sheet-search', { trigger: e.currentTarget });
    input.focus({ preventScroll: true });
  });
  return () => shown;
}
