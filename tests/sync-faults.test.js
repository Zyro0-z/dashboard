// Motor de sincronización ante fallos: port permanente de tmp/engine-faults.mjs (auditoría) y de los arreglos de
// la Ronda 1 (CC-003, 004, 006, 007, 011, 012, 014, 016).
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, serializeDoc, tombstone } from '../js/lib/merge.js';
import { KEYS } from '../js/sync/engine.js';
import { NOW, TOKEN, fakeGithub, fakeLocal, setup, subject } from './helpers/sync-doubles.js';

const DAY = 86_400_000;
const flush = () => new Promise((resolve) => setImmediate(resolve));
const event = (id, updatedAt = NOW, extra = {}) => ({
  id, title: `Evento ${id}`, categoryId: 'cat-other', date: '2026-02-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt, ...extra,
});

/** Motor ya conectado (config + token guardados), listo para syncNow. */
function connected(options = {}) {
  const t = setup(options);
  t.storage.setItem(KEYS.config, JSON.stringify({ owner: 'usuario', repo: 'dashboard-data' }));
  t.storage.setItem(KEYS.token, TOKEN);
  t.storage.setItem(KEYS.schema, '3');
  return t;
}
const puts = (gh) => gh.requests.filter((r) => r.init.method === 'PUT').length;
const gets = (gh) => gh.requests.filter((r) => (r.init.method ?? 'GET') === 'GET').length;

// ---------- CC-003: peticiones sin límite de tiempo ----------

test('CC-003: una petición colgada se aborta a los 20 s (offline) y el siguiente sync no queda «busy»', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gh = fakeGithub();
  gh.hang = true;
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  const first = s.engine.syncNow('auto');
  await flush();
  assert.equal(s.engine.getState().status, 'syncing');
  t.mock.timers.tick(20_000);
  const result = await first;
  assert.deepEqual(result, { ok: false, error: 'offline' });
  assert.equal(s.engine.getState().status, 'offline');
  gh.hang = false;
  const second = await s.engine.syncNow('manual');
  assert.equal(second.ok, true);
});

test('CC-003: si una petición ni siquiera obedece la señal, el vigilante del ciclo (60 s) libera el estado', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gh = fakeGithub();
  gh.hang = true;
  gh.ignoreSignal = true;
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  const first = s.engine.syncNow('auto');
  await flush();
  t.mock.timers.tick(60_000);
  const result = await first;
  assert.equal(result.ok, false);
  assert.notEqual(s.engine.getState().status, 'syncing');
  gh.hang = false;
  assert.equal((await s.engine.syncNow('manual')).ok, true);
});

// ---------- CC-006: 429/403 con Retry-After ----------

test('CC-006: tras un 429 con Retry-After los disparadores automáticos no vuelven a llamar hasta que pase el tiempo', async () => {
  const gh = fakeGithub();
  gh.status = 429;
  gh.statusHeaders = { 'retry-after': '3600' };
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  const r1 = await s.engine.syncNow('auto');
  assert.equal(r1.error, 'rate-limit');
  assert.equal(gh.requests.length, 1);
  assert.equal((await s.engine.syncNow('auto')).skipped, 'blocked');
  assert.equal((await s.engine.syncNow('auto')).skipped, 'blocked');
  assert.equal(gh.requests.length, 1, 'sin más peticiones mientras dura la espera');
  assert.match(s.engine.getState().message.text, /60 min/);

  gh.status = null;
  s.advance(3600 * 1000 + 1);
  assert.equal((await s.engine.syncNow('auto')).ok, true);
  assert.equal(s.storage.getItem(KEYS.blocked), null, 'un éxito levanta el bloqueo');
});

test('CC-006: el botón manual puede saltarse la espera', async () => {
  const gh = fakeGithub();
  gh.status = 403;
  gh.statusHeaders = { 'retry-after': '120' };
  const s = connected({ gh });
  await s.engine.syncNow('auto');
  gh.status = null;
  assert.equal((await s.engine.syncNow('manual')).ok, true);
});

test('CC-006: sin Retry-After la espera empieza en 60 s, se duplica en fallos seguidos y no pasa de 15 min', async () => {
  const gh = fakeGithub();
  gh.status = 429;
  const s = connected({ gh });
  const waits = [];
  for (let i = 0; i < 7; i++) {
    await s.engine.syncNow('manual');
    const until = Number(s.storage.getItem(KEYS.blocked));
    waits.push((until - NOW) / 1000);
  }
  assert.deepEqual(waits, [60, 120, 240, 480, 900, 900, 900]);
});

test('CC-006: el bloqueo sobrevive a un reinicio de la app (se guarda) y disconnect() lo borra', async () => {
  const gh = fakeGithub();
  gh.status = 429;
  gh.statusHeaders = { 'retry-after': '600' };
  const s = connected({ gh });
  await s.engine.syncNow('auto');
  assert.ok(Number(s.storage.getItem(KEYS.blocked)) > NOW);
  s.engine.disconnect();
  assert.equal(s.storage.getItem(KEYS.blocked), null);
});

// ---------- CC-011: 422 que no es conflicto de sha ----------

test('CC-011: un 422 «too large» no se reintenta ni se llama conflicto', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  gh.putResponse = { status: 422, body: { message: 'Invalid request. content is too large' } };
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  const r = await s.engine.syncNow('manual');
  assert.equal(r.error, 'too-large');
  assert.equal(gets(gh), 1);
  assert.equal(puts(gh), 1);
  assert.equal(s.engine.getState().errorCode, 'too-large');
});

test('CC-011: otro 422 inesperado es un error http con el motivo, sin reintentos', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  gh.putResponse = { status: 422, body: { message: 'Validation Failed' } };
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  const r = await s.engine.syncNow('manual');
  assert.equal(r.error, 'http');
  assert.equal(puts(gh), 1);
  assert.match(s.engine.getState().message.text, /422/);
});

test('CC-011: un 422 que habla del sha sí es conflicto y se reintenta; el 409 también', async () => {
  for (const [status, message] of [[422, "Invalid request. \"sha\" wasn't supplied."], [409, 'data.json does not match abc']]) {
    const gh = fakeGithub({ doc: emptyDoc() });
    gh.putResponse = { status, body: { message } };
    const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
    const r = await s.engine.syncNow('manual');
    assert.equal(r.error, 'conflict', `${status}`);
    assert.equal(puts(gh), 3);
  }
});

// ---------- CC-004: registros inválidos en la nube ----------

const longTitle = 'x'.repeat(500);

test('CC-004: un registro inválido en la nube se aparta; el resto se fusiona y se anota «1 registro ignorado»', async () => {
  const cloud = { ...emptyDoc(), subjects: [subject('s1', NOW - 1000)], events: [event('mal', NOW, { title: longTitle }), event('bien', NOW)] };
  const gh = fakeGithub({ doc: cloud });
  const local = fakeLocal();
  const s = connected({ gh, local });
  const r = await s.engine.syncNow('manual');
  assert.equal(r.ok, true);
  assert.deepEqual(local.doc.subjects.map((x) => x.id), ['s1']);
  assert.deepEqual(local.doc.events.map((x) => x.id), ['bien']);
  assert.equal(s.engine.getState().status, 'idle');
  assert.equal(s.engine.getState().ignored, 1);
  assert.match(s.engine.getState().message.text, /1 registro ignorado/);
  assert.equal(puts(gh), 0, 'no hay nada nuevo que subir');
});

test('CC-004: al subir cambios propios se CONSERVA el registro en cuarentena en la nube', async () => {
  const cloud = { ...emptyDoc(), events: [event('mal', NOW, { title: longTitle })] };
  const gh = fakeGithub({ doc: cloud });
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('propio', NOW + 5)] }) });
  assert.equal((await s.engine.syncNow('manual')).pushed, true);
  const ids = JSON.parse(gh.file.text).events.map((x) => x.id).sort();
  assert.deepEqual(ids, ['mal', 'propio']);
});

test('CC-004: un registro local inválido no se sube (F6) y no bloquea a los demás dispositivos', async () => {
  const gh = fakeGithub();
  const a = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('mal', NOW, { title: longTitle }), event('bien', NOW)] }) });
  assert.equal((await a.engine.syncNow('manual')).ok, true);
  assert.deepEqual(JSON.parse(gh.file.text).events.map((x) => x.id), ['bien']);
  assert.equal(a.engine.getState().ignored, 1);

  const bLocal = fakeLocal();
  const b = connected({ gh, local: bLocal });
  assert.equal((await b.engine.syncNow('manual')).ok, true);
  assert.deepEqual(bLocal.doc.events.map((x) => x.id), ['bien']);
  assert.equal(b.engine.getState().ignored, 0);
  assert.equal((await a.engine.syncNow('manual')).ok, true, 'A tampoco se bloquea en el siguiente ciclo');
});

test('CC-004: si el local inválido existe en la nube en versión válida, se mantiene la de la nube', async () => {
  const cloud = { ...emptyDoc(), events: [event('e1', NOW - 100, { title: 'bueno' })] };
  const gh = fakeGithub({ doc: cloud });
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1', NOW, { title: longTitle })] }) });
  await s.engine.syncNow('manual');
  assert.equal(JSON.parse(gh.file.text).events[0].title, 'bueno');
  assert.equal(s.engine.getState().ignored, 1);
});

test('CC-014: elementos nulos o que no son objetos siguen siendo un documento remoto inválido (fatal, sin bucle)', async () => {
  for (const events of [[null], [5], ['x'], [[]]]) {
    const gh = fakeGithub();
    gh.file = { text: JSON.stringify({ ...emptyDoc(), events }), sha: 'sha-9', etag: '"e9"' };
    const s = connected({ gh });
    const r = await s.engine.syncNow('manual');
    assert.equal(r.error, 'invalid-remote', JSON.stringify(events));
    assert.equal(puts(gh), 0);
    assert.equal((await s.engine.syncNow('auto')).skipped, 'fatal');
  }
});

// ---------- CC-007: reloj ----------

test('CC-007: con la cabecera Date de GitHub, un reloj local adelantado no purga tombstones', async () => {
  const dead = tombstone(event('e1', NOW - 10 * DAY), NOW - 10 * DAY);
  const cloud = { ...emptyDoc(), events: [dead] };
  const gh = fakeGithub({ doc: cloud });
  gh.getHeaders = { date: new Date(NOW).toUTCString() };
  const local = fakeLocal({ ...emptyDoc(), events: [dead] });
  const s = connected({ gh, local });
  s.setNow(NOW + 100 * DAY); // reloj del dispositivo mal puesto
  await s.engine.syncNow('manual');
  assert.equal(local.doc.events.length, 1, 'el tombstone sigue en local');
  assert.equal(JSON.parse(gh.file.text).events.length, 1, 'y en la nube');
});

test('CC-007: sin cabecera Date se usa el reloj del dispositivo (comportamiento anterior)', async () => {
  const dead = tombstone(event('e1', NOW - 10 * DAY), NOW - 10 * DAY);
  const gh = fakeGithub({ doc: { ...emptyDoc(), events: [dead] } });
  const local = fakeLocal();
  const s = connected({ gh, local });
  s.setNow(NOW + 100 * DAY);
  await s.engine.syncNow('manual');
  assert.equal(JSON.parse(gh.file.text).events.length, 0);
});

// ---------- CC-012: desconectar durante un ciclo ----------

test('CC-012: desconectar con un ciclo en vuelo no sube nada ni reescribe claves', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const gh = fakeGithub();
  const gated = async (...args) => {
    await gate;
    return gh.fetch(...args);
  };
  const local = fakeLocal({ ...emptyDoc(), events: [event('e1')] });
  const s = connected({ gh, local, options: { fetch: gated } });
  const inflight = s.engine.syncNow('manual');
  await flush();
  s.engine.disconnect();
  release();
  const result = await inflight;
  assert.equal(result.ok, false);
  assert.equal(puts(gh), 0);
  assert.equal(local.applied, 0);
  for (const key of [KEYS.sha, KEYS.last, KEYS.schema, KEYS.etag, KEYS.config, KEYS.token]) assert.equal(s.storage.getItem(key), null, key);
  assert.equal(s.engine.getState().status, 'off');
});

test('CC-012: tras desconectar y reconectar, el ciclo viejo no interfiere con el nuevo', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const gh = fakeGithub();
  let first = true;
  const gated = async (...args) => {
    if (first) {
      first = false;
      await gate;
    }
    return gh.fetch(...args);
  };
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }), options: { fetch: gated } });
  const stale = s.engine.syncNow('manual');
  await flush();
  s.engine.disconnect();
  const reconnected = await s.engine.connect({ owner: 'usuario', repo: 'dashboard-data', token: TOKEN });
  assert.equal(reconnected.ok, true);
  release();
  await stale;
  assert.equal(s.engine.getState().status, 'idle');
  assert.equal(puts(gh), 1);
});

// ---------- CC-016: agrupar subidas ----------

test('CC-016: 50 ediciones en 10 minutos con disparadores automáticos suben como mucho 2 veces', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  const local = fakeLocal();
  const s = connected({ gh, local });
  assert.equal((await s.engine.syncNow('start')).ok, true);
  const base = puts(gh);
  for (let i = 0; i < 50; i++) {
    s.advance(12_000);
    local.doc = { ...local.doc, events: [...local.doc.events, event(`e${i}`, s.engine && NOW + i)] };
    s.engine.markDirty();
    if (i % 5 === 4) await s.engine.syncNow('auto'); // el sondeo de 60 s
  }
  s.advance(30_000); // pasa el silencio de 30 s: dispara el aplazador
  await s.engine.syncNow('auto');
  assert.ok(puts(gh) - base <= 2, `PUT en la ráfaga: ${puts(gh) - base}`);
  assert.equal(JSON.parse(gh.file.text).events.length, 50, 'y no se pierde ninguna edición');
  assert.equal(s.engine.getState().status, 'idle');
});

test('CC-016: un cambio reciente se aplaza (pendiente) y se sube al pasar el silencio; «flush» y manual suben ya', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  const local = fakeLocal();
  const s = connected({ gh, local });
  await s.engine.syncNow('start');
  local.doc = { ...local.doc, events: [event('e1')] };
  s.engine.markDirty();
  const deferred = await s.engine.syncNow('auto');
  assert.deepEqual([deferred.ok, deferred.pushed, deferred.deferred], [true, false, true]);
  assert.equal(s.engine.getState().status, 'pending');
  s.advance(31_000);
  assert.equal((await s.engine.syncNow('auto')).pushed, true);

  s.advance(5_000);
  local.doc = { ...local.doc, events: [...local.doc.events, event('e2', NOW + 1)] };
  s.engine.markDirty();
  assert.equal((await s.engine.syncNow('flush')).pushed, true, 'al pasar a segundo plano se sube sin esperar');
  s.advance(1_000);
  local.doc = { ...local.doc, events: [...local.doc.events, event('e3', NOW + 2)] };
  s.engine.markDirty();
  assert.equal((await s.engine.syncNow('manual')).pushed, true);
});

test('CC-016: como mucho una subida por minuto aunque el silencio ya haya pasado', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  const local = fakeLocal();
  const s = connected({ gh, local });
  await s.engine.syncNow('start');
  local.doc = { ...local.doc, events: [event('e1')] };
  s.engine.markDirty();
  await s.engine.syncNow('flush'); // subida en t0
  s.advance(5_000);
  local.doc = { ...local.doc, events: [...local.doc.events, event('e2', NOW + 1)] };
  s.engine.markDirty();
  s.advance(35_000); // 40 s desde la subida: silencio cumplido, pero < 60 s
  assert.equal((await s.engine.syncNow('auto')).deferred, true);
  s.advance(21_000);
  assert.equal((await s.engine.syncNow('auto')).pushed, true);
});

test('CC-016: al arrancar con cambios pendientes de la sesión anterior se suben sin esperar', async () => {
  const gh = fakeGithub({ doc: emptyDoc() });
  const s = connected({ gh, local: fakeLocal({ ...emptyDoc(), events: [event('e1')] }) });
  s.storage.setItem(KEYS.dirty, '1');
  assert.equal((await s.engine.syncNow('start')).pushed, true);
});
