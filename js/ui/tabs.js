// Pestañas inferiores: role="tablist", aria-selected, paneles con `hidden`, <main data-view>.

import { byId, roles } from './dom.js';

export const VIEWS = ['today', 'calendar', 'radar', 'settings'];

let current = 'today';
let onChange = () => {};

export function currentView() {
  return current;
}

export function setView(view, { focus = false } = {}) {
  if (!VIEWS.includes(view)) return;
  const changed = view !== current;
  current = view;
  const app = byId('app');
  app.dataset.view = view;

  for (const tab of roles(byId('tabbar'), 'tab')) {
    const selected = tab.dataset.tab === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  }
  for (const name of VIEWS) byId(`panel-${name}`).hidden = name !== view;
  if (changed) app.scrollTop = 0;
  onChange(view, changed);
}

export function initTabs(callback) {
  onChange = callback;
  const tabs = roles(byId('tabbar'), 'tab');
  for (const tab of tabs) {
    tab.addEventListener('click', () => setView(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      const index = VIEWS.indexOf(tab.dataset.tab);
      if (event.key === 'ArrowRight') setView(VIEWS[(index + 1) % VIEWS.length], { focus: true });
      else if (event.key === 'ArrowLeft') setView(VIEWS[(index + VIEWS.length - 1) % VIEWS.length], { focus: true });
      else return;
      event.preventDefault();
    });
  }
  setView('today');
}
