// Dobles de prueba compartidos por los tests del motor de sincronización (sin red real ni IndexedDB).
import { decodeUtf8Base64, encodeUtf8Base64 } from '../../js/lib/base64.js';
import { docEquals, emptyDoc, serializeDoc } from '../../js/lib/merge.js';
import { createSyncEngine } from '../../js/sync/engine.js';

export const NOW = 1_800_000_000_000;
export const TOKEN = 'tok_PRUEBA_no_real_0123456789';
export const subject = (id, updatedAt, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', updatedAt, ...extra });

// ---------- Dobles de prueba ----------

export function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

export function response(status, body = null, headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => h[k.toLowerCase()] ?? null, has: (k) => k.toLowerCase() in h },
    json: async () => body,
  };
}

/** GitHub simulado en memoria: un repo con un único data.json. */
export function fakeGithub({ isPrivate = true, doc = null, token = TOKEN } = {}) {
  const gh = {
    isPrivate,
    file: doc ? { text: serializeDoc(doc), sha: 'sha-1', etag: '"e1"' } : null,
    counter: 1,
    requests: [],
    failPutWith: 0, // nº de 409 forzados
    networkDown: false,
    status: null, // fuerza un código en cualquier petición
    onBeforePut: null,
    hang: false, // las peticiones no responden nunca (se cortan solo si reciben AbortSignal)
    ignoreSignal: false, // ...y ni siquiera obedecen la señal
    putResponse: null, // { status, body, headers } fuerza la respuesta a cualquier PUT
    getHeaders: null, // cabeceras extra en las respuestas del GET (p. ej. Date)
    files: new Map(), // archive/<id>.json → texto
    failArchivePut: false,
  };
  const commit = (text) => {
    gh.counter += 1;
    gh.file = { text, sha: `sha-${gh.counter}`, etag: `"e${gh.counter}"` };
    return gh.file;
  };
  gh.setDoc = (d) => commit(serializeDoc(d));
  gh.fetch = async (url, init = {}) => {
    gh.requests.push({ url, init });
    if (gh.networkDown) throw new TypeError('Failed to fetch');
    if (gh.hang) {
      return new Promise((_, reject) => {
        if (!gh.ignoreSignal) init.signal?.addEventListener('abort', () => reject(new DOMException('abortada', 'AbortError')));
      });
    }
    if (gh.status) return response(gh.status, { message: 'forzado' }, gh.statusHeaders ?? {});
    if (init.headers?.Authorization !== `Bearer ${token}`) return response(401, { message: 'Bad credentials' });
    const method = init.method ?? 'GET';
    const archive = /\/contents\/(archive\/[A-Za-z0-9_-]+\.json)$/.exec(url);
    if (archive) {
      const path = archive[1];
      if (method === 'GET') {
        if (!gh.files.has(path)) return response(404, { message: 'Not Found' });
        return response(200, { type: 'file', encoding: 'base64', sha: `f-${path}`, content: encodeUtf8Base64(gh.files.get(path)) });
      }
      if (gh.failArchivePut) return response(500, { message: 'boom' });
      const body = JSON.parse(init.body);
      if (gh.files.has(path)) return response(422, { message: "Invalid request. \"sha\" wasn't supplied." });
      gh.files.set(path, decodeUtf8Base64(body.content));
      return response(201, { content: { sha: `f-${path}` } });
    }
    if (url.endsWith('/contents/data.json')) {
      if (method === 'GET') {
        if (!gh.file) return response(404, { message: 'Not Found' });
        if (init.headers['If-None-Match'] === gh.file.etag) return response(304, null, gh.getHeaders ?? {});
        return response(200, { type: 'file', encoding: 'base64', sha: gh.file.sha, content: encodeUtf8Base64(gh.file.text).replace(/(.{60})/g, '$1\n') }, { etag: gh.file.etag, ...gh.getHeaders });
      }
      const body = JSON.parse(init.body);
      gh.onBeforePut?.(body);
      if (gh.putResponse) return response(gh.putResponse.status, gh.putResponse.body ?? {}, gh.putResponse.headers ?? {});
      if (gh.failPutWith > 0) {
        gh.failPutWith -= 1;
        return response(409, { message: 'conflict' });
      }
      if ((gh.file && body.sha !== gh.file.sha) || (!gh.file && body.sha)) return response(409, { message: 'sha mismatch' });
      const written = commit(decodeUtf8Base64(body.content));
      return response(gh.file ? 200 : 201, { content: { sha: written.sha } }, { etag: '"etag-del-put"' });
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(url)) return response(200, { private: gh.isPrivate });
    return response(404);
  };
  return gh;
}

export function fakeLocal(initial = emptyDoc()) {
  const local = {
    doc: structuredClone(initial),
    applied: 0,
    readDoc: async () => structuredClone(local.doc),
    applyDoc: async (merged) => {
      const changed = !docEquals(local.doc, merged);
      local.doc = structuredClone(merged);
      if (changed) local.applied += 1;
      return changed;
    },
  };
  return local;
}

export function setup({ gh = fakeGithub(), local = fakeLocal(), online = true, options = {} } = {}) {
  const storage = memoryStorage();
  const changes = [];
  let isOnline = online;
  let clock = NOW;
  const engine = createSyncEngine({
    fetch: gh.fetch,
    storage,
    local,
    nowMs: () => clock,
    localStamp: () => '2026-11-29T10:00',
    isOnline: () => isOnline,
    onChange: (s) => changes.push(s),
    ...options,
  });
  return { gh, local, storage, engine, changes, setOnline: (v) => (isOnline = v), setNow: (v) => (clock = v), advance: (ms) => (clock += ms) };
}

export const connectArgs = (extra = {}) => ({ owner: 'usuario', repo: 'dashboard-data', token: TOKEN, ...extra });

