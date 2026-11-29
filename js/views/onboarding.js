// Primer uso (CC-052): sheet de 3 pasos máximo, con salto, que lleva a crear un evento o a cargar ejemplos.
// Se muestra una sola vez: el flag local `dashboard.onboarded` se escribe al terminarlo, saltarlo o cerrarlo.

import { ONBOARDING_FLAG, ONBOARDING_STEPS, isEmptyData, onboardingDecision, stepAfter } from '../lib/onboarding.js';
import { sync } from '../sync/service.js';
import * as store from '../state/store.js';
import { bindChoice } from '../ui/chips.js';
import { byId, role, roles, setData } from '../ui/dom.js';
import { closeSheet, isOpen, openSheet } from '../ui/sheets.js';
import { openers } from './openers.js';
import { loadSampleData } from './settings.js';

const KEY = `dashboard.${ONBOARDING_FLAG}`;
const seen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true; // sin almacenamiento no se podría recordar: mejor no molestar en cada arranque
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* sin almacenamiento */
  }
};

let step = 1;
let termChoice;

function show(next) {
  step = next;
  const sheet = byId('sheet-onboarding');
  setData(sheet, { step: String(step) });
  for (const pane of roles(sheet, 'step')) pane.hidden = Number(pane.dataset.step) !== step;
  for (const dot of roles(sheet, 'dot')) setData(dot, { state: Number(dot.dataset.step) === step ? 'current' : Number(dot.dataset.step) < step ? 'done' : 'todo' });
  role(sheet, 'back').hidden = step === 1;
  role(sheet, 'next').hidden = step === ONBOARDING_STEPS;
  role(sheet, 'skip').hidden = step === ONBOARDING_STEPS;
}

export function initOnboarding() {
  const sheet = byId('sheet-onboarding');
  termChoice = bindChoice(byId('onboarding-term'), 'onboarding-term', { onChange: (v) => store.setPref('activeTerm', v) });
  role(sheet, 'next').addEventListener('click', () => show(stepAfter(step, 1)));
  role(sheet, 'back').addEventListener('click', () => show(stepAfter(step, -1)));
  role(sheet, 'skip').addEventListener('click', () => closeSheet('sheet-onboarding'));
  byId('btn-onboarding-create').addEventListener('click', (event) => {
    const trigger = event.currentTarget;
    closeSheet('sheet-onboarding');
    openers.quickAdd(trigger);
  });
  byId('btn-onboarding-seed').addEventListener('click', async (event) => {
    if (await loadSampleData(event.currentTarget)) closeSheet('sheet-onboarding');
  });
}

/** Tras iniciar el store: muestra la introducción solo si procede (primer uso, sin datos y sin sincronización). */
export function maybeShowOnboarding() {
  if (isOpen('sheet-onboarding')) return;
  const decision = onboardingDecision({ seen: seen(), empty: isEmptyData(store.state), connected: sync.isConnected() });
  if (decision === 'mark') markSeen();
  if (decision !== 'show') return;
  termChoice.set(store.state.prefs.activeTerm);
  show(1);
  openSheet('sheet-onboarding', { trigger: document.body, onClose: markSeen });
}
