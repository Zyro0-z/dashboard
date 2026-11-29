// Estados de la sincronización (lógica pura).

export const SYNC_STATES = ['off', 'idle', 'syncing', 'pending', 'offline', 'error', 'conflict'];

/**
 * Estado visible a partir de la situación interna. Prioridad:
 * sin conexión de cuenta → off · sincronizando → syncing · conflicto (el remoto cambió mientras se subía, agotados los
 * reintentos; se resuelve solo al siguiente ciclo) → conflict · error → error · cambios sin subir → pending ·
 * sin red → offline · resto → idle.
 */
export function deriveStatus({ connected, syncing, error, dirty, online }) {
  if (!connected) return 'off';
  if (syncing) return 'syncing';
  if (error) return error.code === 'conflict' ? 'conflict' : 'error';
  if (dirty) return 'pending';
  if (!online) return 'offline';
  return 'idle';
}

/** ?sync=idle|syncing|pending|offline|error|off → simulación SOLO de la interfaz (sin tocar la red). */
export function parseSyncSim(search) {
  if (!search) return null;
  const value = new URLSearchParams(search).get('sync');
  return SYNC_STATES.includes(value) ? value : null;
}
