// Atajos de teclado de escritorio (CC-048). No actúan mientras se escribe en un campo ni con modificadores.
// La ayuda (`?`) es #sheet-shortcuts, pintada desde la lista oficial de lib/shortcuts.js.

import { now } from '../lib/clock.js';
import { addDays } from '../lib/dates.js';
import { SHORTCUTS, isTypingTarget, resolveShortcut } from '../lib/shortcuts.js';
import * as store from '../state/store.js';
import { byId, clone, role, setData, setText } from './dom.js';
import { closeSheet, isOpen, openSheet } from './sheets.js';
import { currentView, setView } from './tabs.js';
import { clearDetail } from '../views/detail.js';
import { selectDate, setCalendarView, stepCalendar } from '../views/calendar.js';
import { openers } from '../views/openers.js';

function renderHelp() {
  const list = byId('shortcuts-list');
  list.replaceChildren(
    ...SHORTCUTS.map((shortcut) => {
      const row = clone('tpl-shortcut-row');
      setData(row, { group: shortcut.group, action: shortcut.action });
      setText(row, 'label', shortcut.label);
      role(row, 'keys').replaceChildren(
        ...shortcut.keys.map((key) => {
          const kbd = document.createElement('kbd');
          kbd.textContent = key;
          return kbd;
        }),
      );
      return row;
    }),
  );
}

export function openShortcutsHelp(trigger) {
  if (isOpen('sheet-shortcuts')) return closeSheet('sheet-shortcuts');
  renderHelp();
  openSheet('sheet-shortcuts', { trigger });
}

function run(action) {
  const view = currentView();
  switch (action.type) {
    case 'help':
      openShortcutsHelp(document.activeElement);
      break;
    case 'new':
      if (view === 'calendar') openers.quickAdd(document.activeElement, { date: store.state.ui.selectedDate });
      else if (view === 'radar' && store.state.ui.radarScope === 'inbox') openers.quickAdd(document.activeElement, { undated: true });
      else openers.quickAdd(document.activeElement);
      break;
    case 'search':
      byId('btn-search').click();
      break;
    case 'today':
      if (view === 'calendar') selectDate(now().date);
      else setView('today');
      break;
    case 'tab':
      setView(action.value, { focus: false });
      break;
    case 'day':
      selectDate(addDays(store.state.ui.selectedDate, action.value));
      break;
    case 'period':
      stepCalendar(action.value);
      break;
    case 'calview':
      setCalendarView(action.value);
      break;
    case 'escape':
      clearDetail();
      break;
    default:
  }
}

export function initShortcuts() {
  byId('btn-shortcuts').addEventListener('click', (event) => openShortcutsHelp(event.currentTarget));
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const target = event.target;
    const action = resolveShortcut(event, {
      typing: isTypingTarget(target),
      sheetOpen: document.body.hasAttribute('data-scroll-lock'),
      view: currentView(),
      idle: target === document.body || target === document.documentElement || target?.id === 'app-scroll',
    });
    if (!action) return;
    // «?» se escribe con Mayús: con un sheet abierto solo cuenta si es la propia ayuda.
    if (action.type === 'help' && document.body.hasAttribute('data-scroll-lock') && !isOpen('sheet-shortcuts')) return;
    event.preventDefault();
    run(action);
  });
}
