// Sección «Sincronización» de Ajustes y su sheet (#sheet-sync). Solo estructura y estados:
// el estado visible va en #sync-status[data-state], <html data-sync> y [data-connection] de la sección y el sheet.

import { sync } from '../sync/service.js';
import { byId, role, setData, setText, setVisible } from '../ui/dom.js';
import { setIcon } from '../ui/icons.js';
import { closeSheet, confirmDialog, openSheet } from '../ui/sheets.js';
import { showToast } from '../ui/toast.js';

const LABELS = {
  off: 'Desconectada',
  idle: 'Sincronizada',
  syncing: 'Sincronizando',
  pending: 'Pendiente',
  offline: 'Sin conexión',
  error: 'Error',
};
const ICONS = { off: 'cloud-off', idle: 'cloud', syncing: 'sync', pending: 'cloud', offline: 'cloud-off', error: 'alert' };
const SIM_TEXT = 'Simulación de interfaz: no se realiza ninguna petición.';

let busy = false; // mientras se conecta, el mensaje lo gobierna este módulo

function setMessage(kind, text) {
  const el = byId('sync-message');
  el.textContent = text ?? '';
  setData(el, { state: kind });
  el.hidden = !text;
}

const describe = (c) => `${c.subjects} asignaturas, ${c.blocks} bloques, ${c.exceptions} excepciones, ${c.milestones} hitos`;

function askMerge({ local, remote }) {
  return confirmDialog({
    title: 'Fusionar datos',
    message: 'Este dispositivo y la nube ya tienen datos. Se fusionarán sin sobrescribir nada: en cada registro prevalece la versión más reciente.',
    details: [`Este dispositivo: ${describe(local)}`, `Nube: ${describe(remote)}`],
    confirmLabel: 'Fusionar',
  });
}

function render(state) {
  document.documentElement.dataset.sync = state.status;

  const chip = byId('sync-status');
  setData(chip, { state: state.status });
  setText(chip, 'label', LABELS[state.status]);
  setIcon(role(chip, 'icon'), ICONS[state.status]);

  const last = byId('sync-last');
  if (state.last) {
    last.textContent = `${state.last.date} ${state.last.time}`;
    last.setAttribute('datetime', `${state.last.date}T${state.last.time}`);
  } else {
    last.textContent = '—';
    last.removeAttribute('datetime');
  }

  const connection = state.connected ? 'on' : 'off';
  setData(byId('sync-section'), { connection });
  const sheet = byId('sheet-sync');
  setData(sheet, { connection });
  for (const id of ['sync-owner', 'sync-repo']) {
    const input = byId(id);
    input.disabled = state.connected;
    if (state.connected) input.value = id === 'sync-owner' ? state.owner : state.repo;
  }
  byId('sync-token').disabled = state.connected;
  setVisible(byId('btn-sync-connect'), !state.connected);
  setVisible(byId('btn-sync-now'), state.connected);
  setVisible(byId('btn-sync-disconnect'), state.connected);

  // «Cargar datos de ejemplo» se bloquea con la sincronización conectada (evita contaminar la nube).
  const seed = byId('btn-seed');
  if (state.connected) seed.setAttribute('aria-disabled', 'true');
  else seed.removeAttribute('aria-disabled');
  setData(seed, { state: state.connected ? 'locked' : 'available' });

  if (!busy) setMessage(state.message?.kind ?? 'info', state.message?.text ?? '');
}

export function initSync() {
  const form = byId('form-sync');

  byId('btn-sync-open').addEventListener('click', (event) => {
    render(sync.getState());
    openSheet('sheet-sync', { trigger: event.currentTarget });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    setMessage('info', 'Comprobando el repositorio…');
    try {
      const result = await sync.connect({
        owner: byId('sync-owner').value,
        repo: byId('sync-repo').value,
        token: byId('sync-token').value,
        confirmMerge: askMerge,
      });
      busy = false;
      byId('sync-token').value = '';
      if (sync.simulated) {
        setMessage('info', SIM_TEXT);
        return;
      }
      render(sync.getState());
      if (result.ok) {
        closeSheet('sheet-sync');
        showToast('Sincronización conectada.');
      }
    } catch (error) {
      busy = false;
      setMessage(error?.code === 'cancelled' ? 'info' : 'error', error?.message ?? 'No se pudo conectar.');
    }
  });

  byId('btn-sync-now').addEventListener('click', async () => {
    if (sync.simulated) {
      setMessage('info', SIM_TEXT);
      return;
    }
    await sync.syncNow('manual');
  });

  byId('btn-sync-disconnect').addEventListener('click', async (event) => {
    const ok = await confirmDialog({
      title: 'Desconectar sincronización',
      message: 'Se borrará el token de este dispositivo. Tus datos locales y los de la nube se conservan.',
      confirmLabel: 'Desconectar',
      variant: 'danger',
      trigger: event.currentTarget,
    });
    if (!ok) return;
    sync.disconnect();
    if (sync.simulated) setMessage('info', SIM_TEXT);
    else showToast('Sincronización desconectada.');
  });

  sync.subscribe(render);
  render(sync.getState());
}
