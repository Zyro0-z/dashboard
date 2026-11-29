// Motor de sincronización (con dependencias inyectadas para poder probarlo en Node).
//
// Algoritmo: pull → merge con local → aplicar a IndexedDB → si el resultado difiere del remoto, PUT con el sha leído.
// 409/422 (conflicto de sha) → repull + remerge y reintento, máximo 3 veces.
//
// Versiones: si el data.json remoto es de una versión MÁS NUEVA que la del cliente, la sincronización se bloquea
// («Actualiza la app») y NO se escribe nada. Si es más antigua (v2), se migra en memoria y el cliente la sube ya
// migrada en su primera escritura (`migrated` fuerza la subida aunque el contenido coincida).
//
// Secretos: el token vive SOLO en `storage` (localStorage) bajo su propia clave. Este módulo no lo registra,
// no lo copia al estado que expone, ni lo incluye en mensajes de commit ni en errores.

import { SYNC_SCHEMA_VERSION } from '../lib/constants.js';
import { countLive, docEquals, emptyDoc, mergeDocs, readRemoteDoc, serializeDoc } from '../lib/merge.js';
import { deriveStatus } from '../lib/syncstate.js';
import { syncError } from './errors.js';
import { createGithubClient, validateTarget } from './github.js';

export const KEYS = {
  config: 'dashboard.sync.config',
  token: 'dashboard.sync.token',
  etag: 'dashboard.sync.etag',
  sha: 'dashboard.sync.sha',
  dirty: 'dashboard.sync.dirty',
  last: 'dashboard.sync.last',
  deviceId: 'dashboard.sync.deviceId',
  schema: 'dashboard.sync.schema',
};

export const MAX_ATTEMPTS = 3;

const STATUS_MESSAGES = {
  syncing: 'Sincronizando…',
  pending: 'Hay cambios pendientes de sincronizar.',
  offline: 'Sin conexión. Los cambios se subirán cuando vuelva la red.',
  idle: 'Sincronizado.',
};

function randomDeviceId() {
  const c = globalThis.crypto;
  return c?.randomUUID ? c.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
}

/**
 * @param {object} deps
 * @param {typeof fetch} deps.fetch
 * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void, removeItem(k:string):void}} deps.storage
 * @param {{readDoc():Promise<object>, applyDoc(doc:object):Promise<boolean>}} deps.local
 * @param {() => number} deps.nowMs
 * @param {() => string} deps.localStamp  'YYYY-MM-DDTHH:mm' (hora local, del reloj único)
 * @param {() => boolean} [deps.isOnline]
 * @param {(state:object) => void} [deps.onChange]
 * @param {() => Promise<void>|void} [deps.onApplied]  se llama tras cambiar datos locales desde la nube
 * @param {() => Promise<void>|void} [deps.onSynced]   se llama tras cada sincronización correcta
 */
export function createSyncEngine({ fetch, storage, local, nowMs, localStamp, isOnline = () => true, onChange = () => {}, onApplied = () => {}, onSynced = () => {} }) {
  let syncing = false;
  let rerun = false;
  let error = null;
  let offlineFlag = false;
  let seq = 0; // contador de mutaciones locales

  const get = (key) => storage.getItem(key);
  const set = (key, value) => storage.setItem(key, value);
  const del = (key) => storage.removeItem(key);

  function readConfig() {
    try {
      const config = JSON.parse(get(KEYS.config) ?? 'null');
      return config && config.owner && config.repo ? config : null;
    } catch {
      return null;
    }
  }

  const isConnected = () => Boolean(readConfig() && get(KEYS.token));
  const isDirty = () => get(KEYS.dirty) === '1';
  const setDirty = (value) => (value ? set(KEYS.dirty, '1') : del(KEYS.dirty));

  function deviceId() {
    let id = get(KEYS.deviceId);
    if (!id) {
      id = randomDeviceId();
      set(KEYS.deviceId, id);
    }
    return id;
  }

  function readLast() {
    const raw = get(KEYS.last);
    const match = raw && /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(raw);
    return match ? { date: match[1], time: match[2] } : null;
  }

  /** Estado público (nunca incluye el token). */
  function getState() {
    const connected = isConnected();
    const status = deriveStatus({ connected, syncing, error, dirty: isDirty(), online: isOnline() && !offlineFlag });
    let message = null;
    if (status === 'error') message = { kind: 'error', text: error.message };
    else if (STATUS_MESSAGES[status]) message = { kind: 'info', text: STATUS_MESSAGES[status] };
    const config = readConfig();
    return {
      status,
      connected,
      last: readLast(),
      message,
      errorCode: status === 'error' ? error.code : null,
      owner: connected ? config.owner : '',
      repo: connected ? config.repo : '',
    };
  }

  const emit = () => onChange(getState());

  function clientFor({ owner, repo, token }) {
    return createGithubClient({ fetch, owner, repo, token });
  }

  /** Interpreta el texto remoto: versión, migración y validación. Lanza SyncError si no es utilizable. */
  function parseRemote(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw syncError('invalid-remote');
    }
    const read = readRemoteDoc(parsed);
    if (read.tooNew) throw syncError('update-required');
    if (!read.ok) throw syncError('invalid-remote', read.errors[0]);
    return read;
  }

  /** Un ciclo completo con hasta MAX_ATTEMPTS intentos ante conflictos. */
  async function runCycle() {
    const config = readConfig();
    // Tras actualizar la app, el ETag guardado corresponde a una versión anterior del documento: se descarta
    // para obligar a una lectura completa (y a migrar/subir el documento si hace falta).
    if (get(KEYS.schema) !== String(SYNC_SCHEMA_VERSION)) del(KEYS.etag);
    const client = clientFor({ owner: config.owner, repo: config.repo, token: get(KEYS.token) });

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const localDoc = await local.readDoc();
      const storedEtag = get(KEYS.etag);
      const storedSha = get(KEYS.sha);
      const useEtag = attempt === 0 && storedEtag && storedSha;
      const remote = await client.getFile({ etag: useEtag ? storedEtag : null });

      if (remote.status === 'not-modified') {
        // El remoto no ha cambiado desde la última vez: ya está contenido en el local. Solo subimos si hay cambios.
        if (!isDirty()) return { pushed: false, changed: false };
        const merged = mergeDocs(localDoc, emptyDoc(), { now: nowMs() });
        try {
          const sha = await client.putFile({ text: serializeDoc(merged), sha: storedSha, message: `sync ${deviceId()}` });
          if (sha) set(KEYS.sha, sha);
          del(KEYS.etag);
          return { pushed: true, changed: false };
        } catch (e) {
          if (e.code === 'conflict') continue; // el remoto cambió: siguiente intento hace pull completo
          throw e;
        }
      }

      let remoteDoc = emptyDoc();
      let sha = null;
      let migrated = false;
      if (remote.status === 'ok') {
        const read = parseRemote(remote.text);
        remoteDoc = read.doc;
        sha = remote.sha;
        migrated = read.migrated;
      }

      const merged = mergeDocs(localDoc, remoteDoc, { now: nowMs() });
      const changed = await local.applyDoc(merged);
      if (changed) await onApplied();

      const needsPush = remote.status === 'missing' || migrated || !docEquals(merged, remoteDoc);
      if (needsPush) {
        try {
          const newSha = await client.putFile({ text: serializeDoc(merged), sha, message: `sync ${deviceId()}` });
          if (newSha) set(KEYS.sha, newSha);
          else del(KEYS.sha);
          del(KEYS.etag); // el ETag del PUT no corresponde al del GET del archivo
          return { pushed: true, changed };
        } catch (e) {
          if (e.code === 'conflict') continue;
          throw e;
        }
      }

      set(KEYS.sha, sha);
      if (remote.etag) set(KEYS.etag, remote.etag);
      return { pushed: false, changed };
    }
    throw syncError('conflict');
  }

  /**
   * Sincroniza ahora. `reason`: 'manual' | 'auto' | 'start' … Las automáticas no reintentan tras errores fatales.
   * Nunca lanza: devuelve { ok, ... } y deja el error en el estado.
   */
  async function syncNow(reason = 'manual') {
    if (!isConnected()) return { ok: false, skipped: 'off' };
    if (reason !== 'manual' && error?.fatal) return { ok: false, skipped: 'fatal' };
    if (syncing) {
      rerun = true;
      return { ok: false, skipped: 'busy' };
    }
    if (!isOnline()) {
      offlineFlag = true;
      emit();
      return { ok: false, offline: true };
    }

    syncing = true;
    error = null;
    offlineFlag = false;
    emit();
    const seqAtStart = seq;
    let result;
    try {
      result = { ok: true, ...(await runCycle()) };
      set(KEYS.schema, String(SYNC_SCHEMA_VERSION));
      set(KEYS.last, localStamp());
      if (seq === seqAtStart) setDirty(false); // si hubo ediciones durante el ciclo, siguen pendientes
      try {
        await onSynced();
      } catch {
        /* limpieza no crítica */
      }
    } catch (e) {
      if (e?.code === 'offline') offlineFlag = true;
      else error = e?.code ? e : syncError('http');
      result = { ok: false, error: e?.code ?? 'http' };
    } finally {
      syncing = false;
      emit();
    }
    if (rerun) {
      rerun = false;
      queueMicrotask(() => syncNow('auto'));
    }
    return result;
  }

  /** Marca cambios locales sin subir (la persistencia permite reintentar tras cerrar la app). */
  function markDirty() {
    if (!isConnected()) return;
    seq += 1;
    setDirty(true);
    emit();
  }

  /**
   * Conecta este dispositivo. Valida el repositorio (debe ser privado) ANTES de guardar nada.
   * Si hay datos locales y remotos, pide confirmación (se fusionan; no se sobrescribe).
   * Lanza SyncError si algo falla.
   */
  async function connect({ owner, repo, token, confirmMerge }) {
    owner = (owner ?? '').trim();
    repo = (repo ?? '').trim();
    token = (token ?? '').trim();
    const invalid = validateTarget(owner, repo) ?? (token ? null : 'Introduce el token de acceso.');
    if (invalid) throw syncError('invalid-input', invalid);

    const client = clientFor({ owner, repo, token });
    const info = await client.getRepo();
    if (info.private !== true) throw syncError('public-repo');

    const remote = await client.getFile({ etag: null });
    if (remote.status === 'ok') {
      const read = parseRemote(remote.text);
      const localCounts = countLive(await local.readDoc());
      const remoteCounts = countLive(read.doc);
      if (localCounts.total > 0 && remoteCounts.total > 0 && confirmMerge) {
        const accepted = await confirmMerge({ local: localCounts, remote: remoteCounts });
        if (!accepted) throw syncError('cancelled');
      }
    }

    set(KEYS.config, JSON.stringify({ owner, repo }));
    set(KEYS.token, token);
    del(KEYS.etag);
    del(KEYS.sha);
    error = null;
    offlineFlag = false;
    setDirty(true);
    emit();
    return syncNow('manual');
  }

  /** Borra token y vínculo de ESTE dispositivo. Los datos (locales y en la nube) se conservan. */
  function disconnect() {
    for (const key of [KEYS.config, KEYS.token, KEYS.etag, KEYS.sha, KEYS.dirty, KEYS.last, KEYS.schema]) del(key);
    error = null;
    offlineFlag = false;
    emit();
  }

  /** Re-emite el estado (p. ej. cuando cambia la conectividad). */
  function refreshStatus() {
    if (!isOnline()) offlineFlag = true;
    emit();
  }

  return { getState, connect, syncNow, disconnect, markDirty, refreshStatus, isConnected };
}
