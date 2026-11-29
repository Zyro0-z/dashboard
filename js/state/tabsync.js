// Aviso entre pestañas (BroadcastChannel): cuando una pestaña cambia los datos las demás se refrescan, para que
// ninguna edite sobre una copia vieja (CC-005). Sin BroadcastChannel (iOS < 15.4) no hace nada.

export function createTabSync({ name = 'dashboard-data', onChange, Channel = globalThis.BroadcastChannel } = {}) {
  if (typeof Channel !== 'function') return { notify() {}, close() {}, supported: false };
  const channel = new Channel(name);
  channel.onmessage = (event) => {
    if (event.data?.type === 'changed') onChange();
  };
  return {
    supported: true,
    notify: () => channel.postMessage({ type: 'changed' }),
    close: () => channel.close(),
  };
}
