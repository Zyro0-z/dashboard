// Motor de sincronización (con dependencias inyectadas para poder probarlo en Node).
//
// Algoritmo: pull → merge con local → aplicar a IndexedDB → si el resultado difiere del remoto, PUT con el sha leído.
// 409/422-sha (conflicto de sha) → repull + remerge y reintento, máximo 3 veces.
//
// Robustez (Ronda 1): cada petición tiene límite de tiempo (20 s) y el ciclo entero un vigilante (60 s); disconnect()
// cancela el ciclo en vuelo (no escribe nada más); tras 429/403 con Retry-After las automáticas esperan; los
// registros inválidos de la nube se APARTAN (cuarentena) sin bloquear; lo que se sube se valida antes; las subidas
// automáticas se agrupan (silencio de 30 s tras la última edición, máx. 1 por minuto; «flush» y manual, ya).
// El reloj de referencia para purgar tombstones nunca supera en más de 1 día a la hora del servidor (cabecera Date).
//
// Versiones: si el data.json remoto es de una versión MÁS NUEVA que la del cliente, la sincronización se bloquea
// («Actualiza la app») y NO se escribe nada. Si es más antigua (v2), se migra en memoria y el cliente la sube ya
// migrada en su primera escritura (`migrated` fuerza la subida aunque el contenido coincida).
//
// Secretos: el token vive SOLO en `storage` (localStorage) bajo su propia clave. Este módulo no lo registra,
// no lo copia al estado que expone, ni lo incluye en mensajes de commit ni en errores.

import { SYNC_SCHEMA_VERSION } from '../lib/constants.js';
import {
  buildUploadDoc, countLive, docEquals, emptyDoc, mergeDocs, readRemoteDoc, rebuildRemoteDoc, recordProblems, serializeDoc,
} from '../lib/merge.js';
import { archivePath, validateArchiveBody } from '../lib/archive.js';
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
  blocked: 'dashboard.sync.blocked', // epoch ms hasta el que las sincronizaciones automáticas esperan (rate limit)
};

export const MAX_ATTEMPTS = 3;
export const CYCLE_TIMEOUT_MS = 60_000;
export const QUIET_MS = 30_000; // silencio tras la última edición antes de subir automáticamente
export const MIN_PUSH_MS = 60_000; // separación mínima entre subidas automáticas
export const RATE_BASE_MS = 60_000;
export const RATE_MAX_MS = 15 * 60_000;
const RETRY_AFTER_MAX_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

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
 * @param {number} [deps.cycleTimeoutMs]  vigilante del ciclo completo
 * @param {number} [deps.quietMs]         silencio exigido tras la última edición para subir en automático
 * @param {number} [deps.minPushMs]       separación mínima entre subidas automáticas
 */
export function createSyncEngine({
  fetch, storage, local, nowMs, localStamp, isOnline = () => true, onChange = () => {}, onApplied = () => {}, onSynced = () => {},
  cycleTimeoutMs = CYCLE_TIMEOUT_MS, quietMs = QUIET_MS, minPushMs = MIN_PUSH_MS,
}) {
  let syncing = false;
  let rerun = false;
  let error = null;
  let offlineFlag = false;
  let seq = 0; // contador de mutaciones locales
  let current = null; // ciclo en vuelo: { cancelled, stale }
  let lastEditAt = 0;
  let lastPushAt = -Infinity;
  let rateStreak = 0;
  let ignored = 0; // registros inválidos apartados o sin subir en el último ciclo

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

  const blockedUntil = () => Number(get(KEYS.blocked)) || 0;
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
    if (status === 'conflict') {
      message = { kind: 'error', text: error.message };
    } else if (status === 'error') {
      const wait = error.code === 'rate-limit' ? blockedUntil() - nowMs() : 0;
      message = { kind: 'error', text: wait > 0 ? `${error.message} Reintento en ${Math.ceil(wait / 60_000)} min.` : error.message };
    } else if (status === 'idle' && ignored > 0) {
      message = { kind: 'info', text: `Sincronizado. ${ignored} ${ignored === 1 ? 'registro ignorado' : 'registros ignorados'}.` };
    } else if (STATUS_MESSAGES[status]) message = { kind: 'info', text: STATUS_MESSAGES[status] };
    const config = readConfig();
    return {
      status,
      connected,
      last: readLast(),
      message,
      errorCode: status === 'error' || status === 'conflict' ? error.code : null,
      ignored,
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

  /** ¿Puede este disparador SUBIR ya? Manual y «flush» (app a segundo plano) siempre; el resto, tras el silencio y el mínimo. */
  function mayPush(reason) {
    if (reason === 'manual' || reason === 'flush') return true;
    const t = nowMs();
    return t - lastEditAt >= quietMs && t - lastPushAt >= minPushMs;
  }

  /** Tiempo de referencia para purgar y sellar huérfanos: el del dispositivo, sin pasar de 1 día sobre el del servidor. */
  const trustedNow = (serverDate) => (serverDate ? Math.min(nowMs(), serverDate + DAY_MS) : nowMs());

  /**
   * Archivo de histórico: el CONTENIDO de cada archivo vive en `archive/<id>.json` (inmutable, no entra en data.json).
   * Se SUBE antes de escribir data.json (que ya lleva los tombstones de lo archivado): si falla, data.json no cambia y
   * nada se pierde. Se BAJA lo que falta tras aplicar el documento fusionado; si no se puede, se reintenta en el siguiente ciclo.
   */
  async function pushArchiveBodies(client, cancelled) {
    if (!local.pendingArchiveUploads) return;
    for (const item of await local.pendingArchiveUploads()) {
      cancelled();
      try {
        await client.putFile({ path: archivePath(item.id), text: item.text, message: `archive ${deviceId()}` });
      } catch (e) {
        if (e.code !== 'conflict') throw e; // ya existía: el contenido es inmutable, vale el que hay
      }
      cancelled();
      await local.markArchiveUploaded(item.id);
    }
  }

  async function pullArchiveBodies(client, cancelled) {
    if (!local.missingArchiveIds) return;
    for (const id of await local.missingArchiveIds()) {
      cancelled();
      const file = await client.getFile({ path: archivePath(id) });
      if (file.status !== 'ok') continue; // aún no está en la nube: se reintentará
      let body;
      try {
        body = JSON.parse(file.text);
      } catch {
        continue;
      }
      if (validateArchiveBody(body, id).length) continue; // inválido o de una versión más nueva: no se guarda
      cancelled();
      await local.storeArchiveBody(id, body);
    }
  }

  /** Un ciclo completo con hasta MAX_ATTEMPTS intentos ante conflictos. Cancelable: `run.cancelled`. */
  async function runCycle(run, reason) {
    const config = readConfig();
    const cancelled = () => {
      if (run.cancelled) throw syncError('cancelled');
    };
    // Tras actualizar la app, el ETag guardado corresponde a una versión anterior del documento: se descarta
    // para obligar a una lectura completa (y a migrar/subir el documento si hace falta).
    if (get(KEYS.schema) !== String(SYNC_SCHEMA_VERSION)) del(KEYS.etag);
    const client = clientFor({ owner: config.owner, repo: config.repo, token: get(KEYS.token) });

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const localDoc = await local.readDoc();
      cancelled();
      const storedEtag = get(KEYS.etag);
      const storedSha = get(KEYS.sha);
      const useEtag = attempt === 0 && storedEtag && storedSha;
      const remote = await client.getFile({ etag: useEtag ? storedEtag : null });
      cancelled();
      const now = trustedNow(remote.serverDate);

      if (remote.status === 'not-modified') {
        // El remoto no ha cambiado desde la última vez: ya está contenido en el local. Solo subimos si hay cambios.
        if (!isDirty()) {
          await pullArchiveBodies(client, cancelled);
          return { pushed: false, changed: false };
        }
        // Con un registro local inválido hace falta el contenido remoto (para no pisar su versión válida): lectura completa.
        const hasInvalid = Object.entries(localDoc).some(([name, list]) => Array.isArray(list) && list.some((r) => r && recordProblems(name, r).length));
        if (hasInvalid) continue;
        if (!mayPush(reason)) return { pushed: false, changed: false, deferred: true };
        const merged = mergeDocs(localDoc, emptyDoc(), { now });
        try {
          cancelled();
          await pushArchiveBodies(client, cancelled);
          const sha = await client.putFile({ text: serializeDoc(merged), sha: storedSha, message: `sync ${deviceId()}` });
          cancelled();
          lastPushAt = nowMs();
          if (sha) set(KEYS.sha, sha);
          del(KEYS.etag);
          return { pushed: true, changed: false };
        } catch (e) {
          if (e.code === 'conflict') continue; // el remoto cambió: siguiente intento hace pull completo
          throw e;
        }
      }

      let remoteDoc = emptyDoc();
      let quarantined = {};
      let quarantinedCount = 0;
      let sha = null;
      let migrated = false;
      if (remote.status === 'ok') {
        const read = parseRemote(remote.text);
        remoteDoc = read.doc;
        quarantined = read.quarantined;
        quarantinedCount = read.quarantinedCount;
        sha = remote.sha;
        migrated = read.migrated;
      }

      const merged = mergeDocs(localDoc, remoteDoc, { now });
      cancelled();
      const changed = await local.applyDoc(merged);
      cancelled();
      if (changed) await onApplied();
      await pullArchiveBodies(client, cancelled);

      const upload = buildUploadDoc(merged, remoteDoc, quarantined);
      const needsPush = remote.status === 'missing' || migrated || !docEquals(upload.doc, rebuildRemoteDoc(remoteDoc, quarantined));
      if (needsPush) {
        if (!mayPush(reason)) return { pushed: false, changed, deferred: true, ignored: upload.ignored };
        try {
          cancelled();
          await pushArchiveBodies(client, cancelled);
          const newSha = await client.putFile({ text: serializeDoc(upload.doc), sha, message: `sync ${deviceId()}` });
          cancelled();
          lastPushAt = nowMs();
          if (newSha) set(KEYS.sha, newSha);
          else del(KEYS.sha);
          del(KEYS.etag); // el ETag del PUT no corresponde al del GET del archivo
          return { pushed: true, changed, ignored: upload.ignored };
        } catch (e) {
          if (e.code === 'conflict') continue;
          throw e;
        }
      }

      cancelled();
      set(KEYS.sha, sha);
      // Con registros en cuarentena no se guarda el ETag: así el siguiente ciclo lee el documento completo y no sube
      // una copia sin ellos.
      if (remote.etag && quarantinedCount === 0) set(KEYS.etag, remote.etag);
      else del(KEYS.etag);
      return { pushed: false, changed, ignored: upload.ignored };
    }
    throw syncError('conflict');
  }

  /** Espera tras un rate limit: lo que pida GitHub (máx. 1 h) o 60 s duplicándose hasta 15 min. */
  function blockAfterRateLimit(e) {
    const wait = e.retryAfter != null ? Math.min(e.retryAfter * 1000, RETRY_AFTER_MAX_MS) : Math.min(RATE_BASE_MS * 2 ** rateStreak, RATE_MAX_MS);
    rateStreak += 1;
    set(KEYS.blocked, String(nowMs() + wait));
  }

  /**
   * Sincroniza ahora. `reason`: 'manual' | 'auto' | 'start' | 'flush' … Las no manuales no reintentan tras errores
   * fatales ni durante una espera por rate limit. Nunca lanza: devuelve { ok, ... } y deja el error en el estado.
   */
  async function syncNow(reason = 'manual') {
    if (!isConnected()) return { ok: false, skipped: 'off' };
    if (reason !== 'manual' && error?.fatal) return { ok: false, skipped: 'fatal' };
    if (reason !== 'manual' && blockedUntil() > nowMs()) return { ok: false, skipped: 'blocked' };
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
    const run = { cancelled: false, stale: false };
    current = run;
    let watchdog = null;
    let result;
    try {
      const timeout = new Promise((_, reject) => {
        watchdog = setTimeout(() => {
          run.cancelled = true; // el ciclo en vuelo ya no escribirá nada
          reject(syncError('offline'));
        }, cycleTimeoutMs);
      });
      const cycle = runCycle(run, reason);
      cycle.catch(() => {}); // si el vigilante gana, el ciclo huérfano acaba solo sin rechazos sin capturar
      const outcome = await Promise.race([cycle, timeout]);
      if (run.cancelled) throw syncError('cancelled');
      result = { ok: true, ...outcome };
      if (outcome.ignored !== undefined) ignored = outcome.ignored;
      rateStreak = 0;
      del(KEYS.blocked);
      set(KEYS.schema, String(SYNC_SCHEMA_VERSION));
      set(KEYS.last, localStamp());
      // Si hubo ediciones durante el ciclo, o la subida se aplazó, los cambios siguen pendientes.
      if (seq === seqAtStart && !outcome.deferred) setDirty(false);
      try {
        await onSynced();
      } catch {
        /* limpieza no crítica */
      }
    } catch (e) {
      if (run.stale) result = { ok: false, error: 'cancelled' }; // desconectado durante el ciclo: sin efectos
      else {
        if (e?.code === 'offline') offlineFlag = true;
        else error = e?.code ? e : syncError('http');
        if (e?.code === 'rate-limit') blockAfterRateLimit(e);
        result = { ok: false, error: e?.code ?? 'http' };
      }
    } finally {
      clearTimeout(watchdog);
      if (current === run) {
        current = null;
        syncing = false;
        emit();
      }
    }
    if (current === null && !run.stale && rerun) {
      rerun = false;
      queueMicrotask(() => syncNow('auto'));
    }
    return result;
  }

  /** Marca cambios locales sin subir (la persistencia permite reintentar tras cerrar la app). */
  function markDirty() {
    if (!isConnected()) return;
    seq += 1;
    lastEditAt = nowMs();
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
    if (current) {
      // Un ciclo en vuelo se abandona: no hará más peticiones de escritura ni tocará el almacenamiento.
      current.cancelled = true;
      current.stale = true;
      current = null;
      syncing = false;
    }
    rerun = false;
    for (const key of [KEYS.config, KEYS.token, KEYS.etag, KEYS.sha, KEYS.dirty, KEYS.last, KEYS.schema, KEYS.blocked]) del(key);
    error = null;
    offlineFlag = false;
    rateStreak = 0;
    ignored = 0;
    emit();
  }

  /** Re-emite el estado (p. ej. cuando cambia la conectividad). */
  function refreshStatus() {
    if (!isOnline()) offlineFlag = true;
    emit();
  }

  return { getState, connect, syncNow, disconnect, markDirty, refreshStatus, isConnected, hasPending: isDirty };
}
