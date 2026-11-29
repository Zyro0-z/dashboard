import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RETENTION_MS, nextStamp, countLive, docEquals, emptyDoc, ensureUpdatedAt, mergeDocs, mergeRecord, migrateV1ToV2, normalizeDoc,
  serializeDoc, stripSyncFields, tombstone, validateRemoteDoc,
} from '../js/lib/merge.js';
import { decodeUtf8Base64, encodeUtf8Base64 } from '../js/lib/base64.js';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const T = NOW - 10 * DAY; // base de sellos: reciente, para que los tombstones no se purguen

const subject = (id, updatedAt, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', updatedAt, ...extra });
const block = (id, subjectId, updatedAt, extra = {}) => ({ id, subjectId, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory', updatedAt, ...extra });
const milestone = (id, subjectId, updatedAt, extra = {}) => ({
  id, subjectId, type: 'exam', title: `Hito ${id}`, date: '2026-12-01', time: null, status: 'pending', weight: 10, grade: null, checklist: [], updatedAt, ...extra,
});
const doc = (parts = {}) => ({ ...emptyDoc(), ...parts });
const merge = (a, b) => mergeDocs(a, b, { now: NOW });
const byId = (list, id) => list.find((r) => r.id === id);

test('LWW: gana el updatedAt mayor, en cualquier dirección', () => {
  const older = doc({ subjects: [subject('a', 100, { name: 'viejo' })] });
  const newer = doc({ subjects: [subject('a', 200, { name: 'nuevo' })] });
  assert.equal(merge(older, newer).subjects[0].name, 'nuevo');
  assert.equal(merge(newer, older).subjects[0].name, 'nuevo');
});

test('empate: gana el remoto', () => {
  const local = subject('a', 100, { name: 'local' });
  const remote = subject('a', 100, { name: 'remoto' });
  assert.equal(mergeRecord(local, remote).name, 'remoto');
  assert.equal(merge(doc({ subjects: [local] }), doc({ subjects: [remote] })).subjects[0].name, 'remoto');
});

test('registros distintos se unen; el resultado no muta las entradas', () => {
  const a = doc({ subjects: [subject('a', 1)] });
  const b = doc({ subjects: [subject('b', 2)] });
  const before = JSON.stringify([a, b]);
  const m = merge(a, b);
  assert.deepEqual(m.subjects.map((s) => s.id), ['a', 'b']);
  assert.equal(JSON.stringify([a, b]), before);
});

test('tombstones: el borrado posterior gana y la edición posterior resucita', () => {
  const live = doc({ milestones: [milestone('m', 's', T + 100)], subjects: [subject('s', T + 1)] });
  const deleted = doc({ milestones: [tombstone(milestone('m', 's', T + 100), T + 300)], subjects: [subject('s', T + 1)] });
  assert.equal(typeof byId(merge(live, deleted).milestones, 'm').deletedAt, 'number');
  assert.equal(typeof byId(merge(deleted, live).milestones, 'm').deletedAt, 'number');

  const edited = doc({ milestones: [milestone('m', 's', T + 500, { title: 'editado' })], subjects: [subject('s', T + 1)] });
  const resurrected = byId(merge(deleted, edited).milestones, 'm');
  assert.equal(resurrected.deletedAt, undefined);
  assert.equal(resurrected.title, 'editado');
  assert.deepEqual(merge(deleted, edited), merge(edited, deleted));
});

test('purga de tombstones a los 90 días (el límite exacto se conserva)', () => {
  const old = tombstone(milestone('old', 's', 1), NOW - RETENTION_MS - 1);
  const edge = tombstone(milestone('edge', 's', 1), NOW - RETENTION_MS);
  const fresh = tombstone(milestone('fresh', 's', 1), NOW - DAY);
  const m = merge(doc({ subjects: [subject('s', 1)], milestones: [old, edge, fresh] }), emptyDoc());
  assert.deepEqual(m.milestones.map((x) => x.id).sort(), ['edge', 'fresh']);
});

test('idempotencia: merge(merge(a,b), b) == merge(a,b) y merge(m,m) == m', () => {
  const a = doc({
    subjects: [subject('s', T + 10), subject('t', T + 50)],
    milestones: [milestone('m1', 's', T + 20), tombstone(milestone('m2', 's', T + 5), T + 30)],
    gymLog: [{ date: '2026-12-01', done: true, updatedAt: T + 40 }],
    prefs: { gymUrl: { value: 'https://a.example/', updatedAt: T + 10 } },
  });
  const b = doc({
    subjects: [subject('s', T + 99, { name: 'otro' })],
    milestones: [milestone('m1', 's', T + 15), milestone('m3', 's', T + 60)],
    gymRoutine: [{ weekday: 1, name: 'Empuje', time: '19:00', rest: false, updatedAt: T + 70 }],
    prefs: { gymUrl: { value: 'https://b.example/', updatedAt: T + 90 } },
  });
  const m = merge(a, b);
  assert.deepEqual(merge(m, b), m);
  assert.deepEqual(merge(a, m), m);
  assert.deepEqual(merge(m, m), m);
  assert.equal(m.prefs.gymUrl.value, 'https://b.example/');
});

test('conmutatividad y asociatividad (sin empates con contenido distinto)', () => {
  const a = doc({ subjects: [subject('s', T + 10, { name: 'A' })], milestones: [milestone('m', 's', T + 10)] });
  const b = doc({ subjects: [subject('s', T + 20, { name: 'B' })], milestones: [tombstone(milestone('m', 's', T + 10), T + 25)] });
  const c = doc({ subjects: [subject('s', T + 15, { name: 'C' }), subject('u', T + 5)], milestones: [milestone('m', 's', T + 30, { title: 'C' })] });
  assert.deepEqual(merge(a, b), merge(b, a));
  assert.deepEqual(merge(b, c), merge(c, b));
  assert.deepEqual(merge(merge(a, b), c), merge(a, merge(b, c)));
  assert.deepEqual(merge(merge(a, b), c), merge(merge(c, a), b));
});

test('empate con contenido idéntico es conmutativo', () => {
  const x = doc({ subjects: [subject('s', T + 10)] });
  assert.deepEqual(merge(x, structuredClone(x)), merge(structuredClone(x), x));
});

test('padre borrado: sus hijos vivos pasan a tombstone (determinista e idempotente)', () => {
  const deleted = doc({
    subjects: [tombstone(subject('s', T + 10), T + 100)],
    blocks: [tombstone(block('b1', 's', T + 10), T + 100)],
  });
  const withChildren = doc({
    subjects: [subject('s', T + 10)],
    blocks: [block('b1', 's', T + 50), block('b2', 's', T + 60)],
    milestones: [milestone('m', 's', T + 70)],
    exceptions: [{ id: 'x', date: '2026-12-01', kind: 'cancel', blockId: 'b2', room: '', start: '', end: '', label: '', updatedAt: T + 80 }],
  });
  const m = merge(deleted, withChildren);
  assert.equal(countLive(m).total, 0);
  assert.deepEqual(m, merge(withChildren, deleted));
  assert.deepEqual(merge(m, withChildren), m);
  assert.deepEqual(merge(m, m), m);
});

test('hijo con padre inexistente se descarta como huérfano', () => {
  const m = merge(doc({ blocks: [block('b', 'fantasma', 10)] }), emptyDoc());
  assert.equal(countLive(m).blocks, 0);
});

test('gymUrl: gana el sello mayor; vacío también se propaga', () => {
  const a = doc({ prefs: { gymUrl: { value: 'https://a.example/', updatedAt: T + 10 } } });
  const b = doc({ prefs: { gymUrl: { value: '', updatedAt: T + 20 } } });
  assert.equal(merge(a, b).prefs.gymUrl.value, '');
  assert.equal(merge(b, a).prefs.gymUrl.value, '');
});

test('migración v1 → v2: añade updatedAt, respeta el existente y es idempotente', () => {
  const v1 = {
    subjects: [{ id: 's', name: 'X', code: 'X', color: 1, term: 'Q1' }],
    gymRoutine: [{ weekday: 1, name: 'A', time: '19:00', rest: false, updatedAt: 7 }],
    gymLog: [{ date: '2026-12-01', done: true }],
  };
  const v2 = migrateV1ToV2(v1, 1234);
  assert.equal(v2.subjects[0].updatedAt, 1234);
  assert.equal(v2.gymRoutine[0].updatedAt, 7);
  assert.equal(v2.gymLog[0].updatedAt, 1234);
  assert.deepEqual(v2.blocks, []);
  assert.deepEqual(migrateV1ToV2(v2, 9999), v2);
  assert.equal(v1.subjects[0].updatedAt, undefined, 'no muta');
  const same = { a: 1, updatedAt: 5 };
  assert.equal(ensureUpdatedAt(same, 9), same);
});

test('stripSyncFields quita updatedAt y deletedAt', () => {
  assert.deepEqual(stripSyncFields({ id: 'a', updatedAt: 1, deletedAt: 2, x: 3 }), { id: 'a', x: 3 });
});

test('serialización estable y comparación de documentos', () => {
  const a = doc({ subjects: [subject('b', 1), subject('a', 2)] });
  const b = doc({ subjects: [subject('a', 2), subject('b', 1)] });
  assert.equal(serializeDoc(a), serializeDoc(b));
  assert.ok(docEquals(a, b));
  assert.ok(!docEquals(a, doc({ subjects: [subject('a', 3), subject('b', 1)] })));
  assert.deepEqual(normalizeDoc(a).subjects.map((s) => s.id), ['a', 'b']);
  assert.ok(serializeDoc(emptyDoc()).endsWith('}\n'));
});

test('validateRemoteDoc: documento vacío válido, errores de formato y de versión', () => {
  assert.ok(validateRemoteDoc(JSON.parse(serializeDoc(emptyDoc()))).ok);
  assert.ok(!validateRemoteDoc(null).ok);
  assert.ok(!validateRemoteDoc({}).ok);
  assert.ok(!validateRemoteDoc({ ...emptyDoc(), app: 'otra' }).ok);
  const future = validateRemoteDoc({ ...emptyDoc(), schemaVersion: 99 });
  assert.ok(!future.ok);
  assert.match(future.errors[0], /más reciente/);
  const missing = emptyDoc();
  delete missing.milestones;
  assert.ok(!validateRemoteDoc(missing).ok);
});

test('validateRemoteDoc: valida registros vivos pero no los tombstones', () => {
  const bad = doc({ subjects: [{ ...subject('s', 1), color: 99 }] });
  assert.ok(!validateRemoteDoc(bad).ok);
  const tomb = doc({ subjects: [{ id: 's', updatedAt: 5, deletedAt: 5 }] });
  assert.ok(validateRemoteDoc(tomb).ok);
  assert.ok(!validateRemoteDoc(doc({ subjects: [subject('s', 1), subject('s', 2)] })).ok);
  assert.ok(!validateRemoteDoc(doc({ subjects: [subject('s', -1)] })).ok);
  assert.ok(!validateRemoteDoc(doc({ prefs: { gymUrl: { value: 'javascript:alert(1)', updatedAt: 1 } } })).ok);
});

test('countLive ignora tombstones', () => {
  const d = doc({ subjects: [subject('a', 1), tombstone(subject('b', 1), 5)], gymLog: [{ date: '2026-12-01', done: true, updatedAt: 1 }] });
  assert.deepEqual([countLive(d).subjects, countLive(d).gymLog, countLive(d).total], [1, 1, 2]);
});

test('base64 UTF-8: ida y vuelta con acentos, eñes y texto largo', () => {
  const text = 'Cálculo ñandú € — «prueba» '.repeat(5000);
  assert.equal(decodeUtf8Base64(encodeUtf8Base64(text)), text);
  assert.equal(encodeUtf8Base64('ñ'), 'w7E=');
  assert.equal(decodeUtf8Base64('w7E=\n'), 'ñ'); // GitHub devuelve el base64 con saltos de línea
});

test('nextStamp: una escritura local siempre supera al registro previo (reloj congelado o atrasado)', () => {
  assert.equal(nextStamp(undefined, 500), 500);
  assert.equal(nextStamp({ updatedAt: 100 }, 500), 500);
  assert.equal(nextStamp({ updatedAt: 500 }, 500), 501, 'mismo instante: +1');
  assert.equal(nextStamp({ updatedAt: 900 }, 500), 901, 'reloj atrasado respecto al dato previo');
  const stale = subject('a', T + 500);
  const edited = tombstone(stale, nextStamp(stale, T + 500));
  assert.ok(edited.updatedAt > stale.updatedAt);
  assert.equal(typeof byId(merge(doc({ subjects: [edited] }), doc({ subjects: [stale] })).subjects, 'a').deletedAt, 'number');
});
