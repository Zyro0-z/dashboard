import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBackup } from '../js/lib/backup.js';
import { decodeUtf8Base64, encodeUtf8Base64 } from '../js/lib/base64.js';
import { countLive, docEquals, emptyDoc, mergeDocs, readRemoteDoc, serializeDoc } from '../js/lib/merge.js';
import { deriveStatus, parseSyncSim } from '../js/lib/syncstate.js';
import { KEYS, MAX_ATTEMPTS, createSyncEngine } from '../js/sync/engine.js';
import { validateTarget } from '../js/sync/github.js';

const NOW = 1_800_000_000_000;
const TOKEN = 'tok_PRUEBA_no_real_0123456789';
const subject = (id, updatedAt, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', updatedAt, ...extra });

// ---------- Dobles de prueba ----------

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

function response(status, body = null, headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => h[k.toLowerCase()] ?? null, has: (k) => k.toLowerCase() in h },
    json: async () => body,
  };
}

/** GitHub simulado en memoria: un repo con un único data.json. */
function fakeGithub({ isPrivate = true, doc = null, token = TOKEN } = {}) {
  const gh = {
    isPrivate,
    file: doc ? { text: serializeDoc(doc), sha: 'sha-1', etag: '"e1"' } : null,
    counter: 1,
    requests: [],
    failPutWith: 0, // nº de 409 forzados
    networkDown: false,
    status: null, // fuerza un código en cualquier petición
    onBeforePut: null,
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
    if (gh.status) return response(gh.status, { message: 'forzado' });
    if (init.headers?.Authorization !== `Bearer ${token}`) return response(401, { message: 'Bad credentials' });
    const method = init.method ?? 'GET';
    if (url.endsWith('/contents/data.json')) {
      if (method === 'GET') {
        if (!gh.file) return response(404, { message: 'Not Found' });
        if (init.headers['If-None-Match'] === gh.file.etag) return response(304);
        return response(200, { type: 'file', encoding: 'base64', sha: gh.file.sha, content: encodeUtf8Base64(gh.file.text).replace(/(.{60})/g, '$1\n') }, { etag: gh.file.etag });
      }
      const body = JSON.parse(init.body);
      gh.onBeforePut?.(body);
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

function fakeLocal(initial = emptyDoc()) {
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

function setup({ gh = fakeGithub(), local = fakeLocal(), online = true } = {}) {
  const storage = memoryStorage();
  const changes = [];
  let isOnline = online;
  const engine = createSyncEngine({
    fetch: gh.fetch,
    storage,
    local,
    nowMs: () => NOW,
    localStamp: () => '2026-11-29T10:00',
    isOnline: () => isOnline,
    onChange: (s) => changes.push(s),
  });
  return { gh, local, storage, engine, changes, setOnline: (v) => (isOnline = v) };
}

const connectArgs = (extra = {}) => ({ owner: 'usuario', repo: 'dashboard-data', token: TOKEN, ...extra });

// ---------- Tests ----------

test('conectar con data.json inexistente lo crea (PUT sin sha) con un documento válido', async () => {
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1000)] });
  const t = setup({ local });
  const result = await t.engine.connect(connectArgs());
  assert.equal(result.ok, true);
  assert.equal(result.pushed, true);
  const put = t.gh.requests.find((r) => r.init.method === 'PUT');
  const body = JSON.parse(put.init.body);
  assert.equal('sha' in body, false);
  assert.equal(body.message, `sync ${t.storage.getItem(KEYS.deviceId)}`);
  assert.match(body.message, /^sync [0-9a-z-]{4,}$/);
  assert.equal(JSON.parse(t.gh.file.text).subjects[0].id, 'a');
  assert.equal(t.engine.getState().status, 'idle');
  assert.deepEqual(t.engine.getState().last, { date: '2026-11-29', time: '10:00' });
});

test('cabeceras exigidas y GET con cache no-store', async () => {
  const t = setup();
  await t.engine.connect(connectArgs());
  for (const { init } of t.gh.requests) {
    assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(init.headers.Accept, 'application/vnd.github+json');
    assert.equal(init.headers['X-GitHub-Api-Version'], '2022-11-28');
    if (init.method === 'GET') assert.equal(init.cache, 'no-store');
  }
  assert.ok(t.gh.requests.every((r) => r.url.startsWith('https://api.github.com/repos/usuario/dashboard-data')));
});

test('repositorio público: rechazado sin guardar token ni configuración', async () => {
  const t = setup({ gh: fakeGithub({ isPrivate: false }) });
  await assert.rejects(t.engine.connect(connectArgs()), (e) => e.code === 'public-repo' && /público/.test(e.message));
  assert.equal(t.storage.map.size, 0);
  assert.equal(t.engine.isConnected(), false);
  assert.equal(t.gh.requests.some((r) => r.init.method === 'PUT'), false);
});

test('409 al subir: repull + remerge y reintento (incluye cambios que llegaron entre medias)', async () => {
  const remoteDoc = { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] };
  const gh = fakeGithub({ doc: remoteDoc });
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('l', NOW - 4000)] });
  const t = setup({ gh, local });
  let injected = false;
  gh.onBeforePut = () => {
    if (injected) return;
    injected = true; // otro dispositivo sube antes de nuestro PUT
    gh.setDoc({ ...remoteDoc, subjects: [...remoteDoc.subjects, subject('otro', NOW - 3000)] });
  };
  const result = await t.engine.connect(connectArgs({ confirmMerge: async () => true }));
  assert.equal(result.ok, true);
  const ids = JSON.parse(gh.file.text).subjects.map((s) => s.id).sort();
  assert.deepEqual(ids, ['l', 'otro', 'r']);
  assert.deepEqual(local.doc.subjects.map((s) => s.id).sort(), ['l', 'otro', 'r']);
  assert.equal(gh.requests.filter((r) => r.init.method === 'PUT').length, 2);
});

test('409 persistente: se rinde tras 3 intentos con mensaje legible', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', 1)] } });
  gh.failPutWith = 99;
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('l', NOW - 10)] });
  const t = setup({ gh, local });
  const result = await t.engine.connect(connectArgs());
  assert.equal(result.ok, false);
  assert.equal(result.error, 'conflict');
  assert.equal(gh.requests.filter((r) => r.init.method === 'PUT').length, MAX_ATTEMPTS);
  const state = t.engine.getState();
  assert.equal(state.status, 'error');
  assert.match(state.message.text, /conflicto/);
});

test('304: no descarga ni sube nada si no hay cambios; sube si hay cambios locales', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const local = fakeLocal();
  const t = setup({ gh, local });
  await t.engine.connect(connectArgs());
  assert.equal(t.storage.getItem(KEYS.etag) !== null, true, 'guarda el ETag tras un GET sin PUT');
  const puts = () => gh.requests.filter((r) => r.init.method === 'PUT').length;
  const putsBefore = puts();

  const idle = await t.engine.syncNow('auto');
  const lastGet = gh.requests.filter((r) => r.init.method === 'GET').at(-1);
  assert.equal(lastGet.init.headers['If-None-Match'], t.storage.getItem(KEYS.etag));
  assert.equal(idle.ok, true);
  assert.equal(idle.pushed, false);
  assert.equal(puts(), putsBefore);

  local.doc.subjects.push(subject('nuevo', NOW - 1));
  t.engine.markDirty();
  assert.equal(t.engine.getState().status, 'pending');
  const pushed = await t.engine.syncNow('auto');
  assert.equal(pushed.pushed, true);
  assert.equal(puts(), putsBefore + 1);
  assert.ok(JSON.parse(gh.file.text).subjects.some((s) => s.id === 'nuevo'));
  assert.equal(t.engine.getState().status, 'idle');
});

test('sin red: queda pendiente y se recupera al volver', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const t = setup({ gh });
  await t.engine.connect(connectArgs());
  t.local.doc.subjects.push(subject('x', NOW - 1));
  t.engine.markDirty();

  t.setOnline(false);
  const offline = await t.engine.syncNow('auto');
  assert.equal(offline.offline, true);
  assert.equal(t.engine.getState().status, 'pending', 'con cambios sin subir se muestra pendiente');

  t.setOnline(true);
  gh.networkDown = true;
  const failed = await t.engine.syncNow('auto');
  assert.equal(failed.ok, false);
  assert.equal(t.engine.getState().status, 'pending');
  assert.notEqual(t.engine.getState().status, 'error', 'un fallo de red no es un error fatal');

  gh.networkDown = false;
  const ok = await t.engine.syncNow('auto');
  assert.equal(ok.ok, true);
  assert.equal(t.engine.getState().status, 'idle');
  assert.ok(JSON.parse(gh.file.text).subjects.some((s) => s.id === 'x'));
});

test('sin red y sin cambios pendientes: estado offline', async () => {
  const t = setup({ gh: fakeGithub({ doc: emptyDoc() }) });
  await t.engine.connect(connectArgs());
  t.setOnline(false);
  t.engine.refreshStatus();
  assert.equal(t.engine.getState().status, 'offline');
});

test('errores de autenticación y permisos: mensajes legibles y sin reintento automático', async () => {
  for (const [status, code, pattern] of [[401, 'auth', /token/i], [403, 'forbidden', /permisos/], [404, 'not-found', /repositorio/]]) {
    const gh = fakeGithub();
    gh.status = status;
    const t = setup({ gh });
    await assert.rejects(t.engine.connect(connectArgs()), (e) => e.code === code && pattern.test(e.message));
    assert.equal(t.storage.map.size, 0, 'no guarda nada si falla al conectar');
  }
  const t = setup({ gh: fakeGithub({ doc: emptyDoc() }) });
  await t.engine.connect(connectArgs());
  t.gh.status = 401;
  await t.engine.syncNow('manual');
  assert.equal(t.engine.getState().status, 'error');
  const before = t.gh.requests.length;
  t.gh.status = null;
  assert.equal((await t.engine.syncNow('auto')).skipped, 'fatal');
  assert.equal(t.gh.requests.length, before, 'las automáticas se detienen tras un error fatal');
  assert.equal((await t.engine.syncNow('manual')).ok, true, 'la manual reintenta');
});

test('token de otro usuario/caducado: 401 al conectar', async () => {
  const t = setup();
  await assert.rejects(t.engine.connect(connectArgs({ token: 'otro-token' })), (e) => e.code === 'auth');
});

test('primera conexión con datos locales y remotos: pide confirmación y fusiona', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('l', NOW - 4000), subject('m', NOW - 4000)] });
  const t = setup({ gh, local });
  let asked = null;
  const result = await t.engine.connect(connectArgs({ confirmMerge: async (counts) => ((asked = counts), true) }));
  assert.equal(asked.local.subjects, 2);
  assert.equal(asked.remote.subjects, 1);
  assert.equal(result.ok, true);
  assert.equal(countLive(local.doc).subjects, 3);
  assert.equal(countLive(JSON.parse(gh.file.text)).subjects, 3);
});

test('primera conexión cancelada: no se guarda nada y no se escribe en la nube', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('l', NOW - 4000)] });
  const t = setup({ gh, local });
  await assert.rejects(t.engine.connect(connectArgs({ confirmMerge: async () => false })), (e) => e.code === 'cancelled');
  assert.equal(t.storage.map.size, 0);
  assert.equal(gh.requests.some((r) => r.init.method === 'PUT'), false);
});

test('sin datos en uno de los lados no se pide confirmación', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const t = setup({ gh });
  let asked = false;
  await t.engine.connect(connectArgs({ confirmMerge: async () => ((asked = true), true) }));
  assert.equal(asked, false);
  assert.equal(countLive(t.local.doc).subjects, 1);
});

test('data.json remoto inválido: error claro y el remoto no se toca', async () => {
  for (const text of ['esto no es json', JSON.stringify({ app: 'otra' }), JSON.stringify({ ...emptyDoc(), subjects: [{ id: 'x' }] })]) {
    const gh = fakeGithub();
    gh.file = { text, sha: 'sha-x', etag: '"x"' };
    const t = setup({ gh });
    await assert.rejects(t.engine.connect(connectArgs()), (e) => e.code === 'invalid-remote');
    assert.equal(gh.requests.some((r) => r.init.method === 'PUT'), false);
    assert.equal(gh.file.text, text);
  }
});

test('entradas inválidas: propietario, repo y token vacío', async () => {
  const t = setup();
  await assert.rejects(t.engine.connect(connectArgs({ owner: 'no valido!' })), (e) => e.code === 'invalid-input');
  await assert.rejects(t.engine.connect(connectArgs({ repo: '../x' })), (e) => e.code === 'invalid-input');
  await assert.rejects(t.engine.connect(connectArgs({ token: '  ' })), (e) => e.code === 'invalid-input');
  assert.equal(t.gh.requests.length, 0, 'no hay red si los datos no son válidos');
  assert.equal(validateTarget('usuario', 'dashboard-data'), null);
  assert.notEqual(validateTarget('-malo', 'x'), null);
});

test('el borrado se propaga y el otro dispositivo lo aplica (tombstone)', async () => {
  const shared = { ...emptyDoc(), subjects: [subject('a', NOW - 9000)] };
  const gh = fakeGithub({ doc: shared });
  const devA = setup({ gh, local: fakeLocal(shared) });
  const devB = setup({ gh, local: fakeLocal(shared) });
  await devA.engine.connect(connectArgs());
  await devB.engine.connect(connectArgs());

  devA.local.doc.subjects = [{ ...devA.local.doc.subjects[0], deletedAt: NOW - 100, updatedAt: NOW - 100 }];
  devA.engine.markDirty();
  await devA.engine.syncNow('auto');
  await devB.engine.syncNow('auto');
  assert.equal(countLive(devB.local.doc).subjects, 0);
});

test('el token NO aparece en la nube, en backups, en logs, en mensajes de commit ni en el estado público', async () => {
  const logs = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
  for (const k of Object.keys(original)) console[k] = (...a) => logs.push(a.map(String).join(' '));
  let t;
  try {
    const local = fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1000)] });
    t = setup({ local });
    await t.engine.connect(connectArgs());
    await t.engine.syncNow('manual');
    t.gh.status = 401;
    await t.engine.syncNow('manual');
    t.gh.status = null;
    t.gh.networkDown = true;
    await t.engine.syncNow('manual');
  } finally {
    Object.assign(console, original);
  }

  assert.equal(logs.join('\n').includes(TOKEN), false, 'logs');
  for (const { url, init } of t.gh.requests) {
    assert.equal(url.includes(TOKEN), false, 'URL');
    if (init.body) assert.equal(init.body.includes(TOKEN), false, 'cuerpo/commit');
    const { Authorization, ...rest } = init.headers;
    assert.equal(JSON.stringify(rest).includes(TOKEN), false, 'otras cabeceras');
    assert.equal(Authorization, `Bearer ${TOKEN}`);
  }
  assert.equal(t.gh.file.text.includes(TOKEN), false, 'data.json remoto');
  assert.equal(JSON.stringify(t.engine.getState()).includes(TOKEN), false, 'estado público');
  assert.equal(JSON.stringify(t.changes).includes(TOKEN), false, 'eventos de estado');
  assert.equal(JSON.stringify(t.local.doc).includes(TOKEN), false, 'datos locales');
  const holders = [...t.storage.map].filter(([, v]) => v.includes(TOKEN)).map(([k]) => k);
  assert.deepEqual(holders, [KEYS.token], 'solo vive en su propia clave');

  const backup = buildBackup({ ...t.local.doc, prefs: { theme: 'obsidian', activeTerm: 'Q1', gymUrl: '', targets: {} } }, '2026-11-29T10:00');
  assert.equal(JSON.stringify(backup).includes(TOKEN), false, 'backup');
  assert.equal(JSON.stringify(backup).includes('updatedAt'), false, 'el backup no lleva sellos de sync');
});

test('el mensaje de commit es genérico: sin datos personales', async () => {
  const t = setup({ local: fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1, { name: 'Cálculo de Ana' })] }) });
  await t.engine.connect(connectArgs());
  const message = JSON.parse(t.gh.requests.find((r) => r.init.method === 'PUT').init.body).message;
  assert.match(message, /^sync \S+$/);
  assert.equal(/usuario|Ana|Cálculo/.test(message), false);
});

test('desconectar borra token y vínculo pero conserva los datos', async () => {
  const t = setup({ local: fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1)] }) });
  await t.engine.connect(connectArgs());
  t.engine.disconnect();
  assert.equal(t.engine.getState().status, 'off');
  assert.equal([...t.storage.map.values()].some((v) => v.includes(TOKEN)), false);
  assert.equal(countLive(t.local.doc).subjects, 1);
  assert.equal(t.engine.markDirty(), undefined);
});

test('ediciones durante el ciclo siguen pendientes', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  const t = setup({ gh, local: fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1)] }) });
  await t.engine.connect(connectArgs());
  gh.onBeforePut = () => t.engine.markDirty();
  t.local.doc.subjects.push(subject('b', NOW - 1));
  t.engine.markDirty();
  await t.engine.syncNow('auto');
  assert.equal(t.engine.getState().status, 'pending');
});

test('deriveStatus: prioridades', () => {
  const base = { connected: true, syncing: false, error: null, dirty: false, online: true };
  assert.equal(deriveStatus({ ...base, connected: false }), 'off');
  assert.equal(deriveStatus(base), 'idle');
  assert.equal(deriveStatus({ ...base, syncing: true, error: {} }), 'syncing');
  assert.equal(deriveStatus({ ...base, error: {}, dirty: true }), 'error');
  assert.equal(deriveStatus({ ...base, dirty: true, online: false }), 'pending');
  assert.equal(deriveStatus({ ...base, online: false }), 'offline');
});

test('parseSyncSim: solo estados válidos', () => {
  assert.equal(parseSyncSim('?sync=pending'), 'pending');
  assert.equal(parseSyncSim('?now=2026-11-29T10:00&sync=error'), 'error');
  assert.equal(parseSyncSim('?sync=hack'), null);
  assert.equal(parseSyncSim(''), null);
});

test('merge sigue siendo estable tras un ciclo completo de sync', async () => {
  const t = setup({ local: fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1)] }) });
  await t.engine.connect(connectArgs());
  const remote = JSON.parse(t.gh.file.text);
  assert.deepEqual(mergeDocs(t.local.doc, remote, { now: NOW }), mergeDocs(remote, t.local.doc, { now: NOW }));
});

// ---------- Versiones del documento (v2 → v3) ----------

const v2Text = () => readFileSync(new URL('./fixtures/v2-remote.json', import.meta.url), 'utf8');

test('versión remota MÁS NUEVA: bloquea con «Actualiza la app» y no escribe nada', async () => {
  const future = JSON.stringify({ ...emptyDoc(), schemaVersion: 4 });
  const gh = fakeGithub();
  gh.file = { text: future, sha: 'sha-f', etag: '"f"' };
  const local = fakeLocal({ ...emptyDoc(), subjects: [subject('a', NOW - 1000)] });
  const t = setup({ gh, local });

  await assert.rejects(t.engine.connect(connectArgs()), (e) => e.code === 'update-required' && e.fatal && /Actualiza la app/.test(e.message));
  assert.equal(gh.requests.some((r) => r.init.method === 'PUT'), false);
  assert.equal(gh.file.text, future);
  assert.equal(t.storage.getItem(KEYS.token), null, 'no se guarda el token');
  assert.equal(local.applied, 0, 'tampoco se tocan los datos locales');
});

test('si el remoto se actualiza tras conectar, el ciclo se detiene con error y estado error', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const t = setup({ gh });
  await t.engine.connect(connectArgs());
  gh.file = { text: JSON.stringify({ ...emptyDoc(), schemaVersion: 9 }), sha: 'sha-n', etag: '"n"' };
  const putsBefore = gh.requests.filter((r) => r.init.method === 'PUT').length;

  t.engine.markDirty();
  const result = await t.engine.syncNow('manual');
  assert.equal(result.ok, false);
  const state = t.engine.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.errorCode, 'update-required');
  assert.equal(state.message.text, 'Actualiza la app.');
  assert.equal(gh.requests.filter((r) => r.init.method === 'PUT').length, putsBefore);

  const auto = await t.engine.syncNow('auto');
  assert.equal(auto.skipped, 'fatal', 'la sincronización automática no insiste');
});

test('remoto v2: se migra en memoria, se fusiona y se sube YA como v3 aunque el contenido coincida', async () => {
  const gh = fakeGithub();
  gh.file = { text: v2Text(), sha: 'sha-v2', etag: '"v2"' };
  const raw = JSON.parse(v2Text());
  const t = setup({ gh });
  const result = await t.engine.connect(connectArgs());
  assert.equal(result.ok, true);
  assert.equal(result.pushed, true);

  const written = JSON.parse(gh.file.text);
  assert.equal(written.schemaVersion, 3);
  assert.equal(written.milestones, undefined);
  assert.equal(written.events.length, raw.milestones.length, 'ningún hito se pierde');
  assert.equal(written.subjects.length, raw.subjects.length);
  assert.equal(written.blocks.length, raw.blocks.length);
  assert.equal(written.exceptions.length, raw.exceptions.length);
  assert.ok(written.categories.length >= 8);
  assert.ok(Array.isArray(written.activities));
  assert.deepEqual(written.prefs, raw.prefs);
  assert.equal(t.storage.getItem(KEYS.schema), '3');
});

test('remoto v2 + datos locales v3: nada se pierde en ninguno de los dos lados', async () => {
  const gh = fakeGithub();
  gh.file = { text: v2Text(), sha: 'sha-v2', etag: '"v2"' };
  const raw = JSON.parse(v2Text());
  const localEvent = {
    id: 'solo-local', subjectId: null, categoryId: 'cat-medical', title: 'Dentista', date: '2026-12-02', time: '17:00', endTime: null,
    place: '', notes: '', status: 'pending', weight: 0, grade: null, checklist: [], updatedAt: NOW - 100,
  };
  const local = fakeLocal({ ...emptyDoc(), events: [localEvent] });
  const t = setup({ gh, local });
  await t.engine.connect(connectArgs({ confirmMerge: async () => true }));
  const written = JSON.parse(gh.file.text);
  assert.ok(written.events.some((e) => e.id === 'solo-local'));
  assert.equal(written.events.length, raw.milestones.length + 1);
  assert.ok(local.doc.events.some((e) => e.id === 'solo-local'));
  assert.equal(local.doc.events.length, raw.milestones.length + 1, 'el dispositivo recibe también los hitos migrados');
});

test('tras actualizar la app se descarta el ETag viejo para forzar una lectura completa', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const t = setup({ gh });
  await t.engine.connect(connectArgs());
  assert.equal(t.storage.getItem(KEYS.schema), '3');
  t.storage.setItem(KEYS.schema, '2'); // estado dejado por la versión anterior de la app
  t.storage.setItem(KEYS.etag, gh.file.etag);
  t.storage.setItem(KEYS.sha, gh.file.sha);
  t.engine.markDirty();
  await t.engine.syncNow('manual');
  const lastGet = gh.requests.filter((r) => r.init.method === 'GET' && r.url.endsWith('/contents/data.json')).at(-1);
  assert.equal(lastGet.init.headers['If-None-Match'], undefined);
  assert.equal(t.storage.getItem(KEYS.schema), '3');
});

test('onSynced se llama tras cada sincronización correcta y no tras un error', async () => {
  const gh = fakeGithub({ doc: { ...emptyDoc(), subjects: [subject('r', NOW - 5000)] } });
  const storage = memoryStorage();
  let synced = 0;
  const engine = createSyncEngine({
    fetch: gh.fetch, storage, local: fakeLocal(), nowMs: () => NOW, localStamp: () => '2026-11-29T10:00', onSynced: () => { synced += 1; },
  });
  await engine.connect(connectArgs());
  assert.equal(synced, 1);
  gh.networkDown = true;
  engine.markDirty();
  await engine.syncNow('manual');
  assert.equal(synced, 1);
});

test('readRemoteDoc coincide con lo que el motor acepta: v2 migrable y v3 directo', () => {
  assert.ok(readRemoteDoc(JSON.parse(v2Text())).migrated);
  assert.equal(readRemoteDoc(JSON.parse(serializeDoc(emptyDoc()))).migrated, false);
});
