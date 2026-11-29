import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RETENTION_MS, nextStamp, countLive, docEquals, emptyDoc, ensureUpdatedAt, mergeDocs, mergeRecord, migrateV1ToV2, normalizeDoc,
  readRemoteDoc, serializeDoc, stripSyncFields, tombstone, validateRemoteDoc,
} from '../js/lib/merge.js';
import { readFileSync } from 'node:fs';
import { decodeUtf8Base64, encodeUtf8Base64 } from '../js/lib/base64.js';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const T = NOW - 10 * DAY; // base de sellos: reciente, para que los tombstones no se purguen

const subject = (id, updatedAt, extra = {}) => ({ id, name: `Asig ${id}`, code: id.toUpperCase(), color: 1, teacher: '', notes: '', term: 'Q1', updatedAt, ...extra });
const block = (id, subjectId, updatedAt, extra = {}) => ({ id, subjectId, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory', updatedAt, ...extra });
const milestone = (id, subjectId, updatedAt, extra = {}) => ({
  id, subjectId, categoryId: 'cat-exam', title: `Evento ${id}`, date: '2026-12-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', weight: 10, grade: null, checklist: [], updatedAt, ...extra,
});
const category = (id, updatedAt, extra = {}) => ({ id, name: `Cat ${id}`, icon: 'cat-otro', color: 1, emphasis: 'normal', graded: false, order: 1, updatedAt, ...extra });
const activity = (id, categoryId, updatedAt, extra = {}) => ({ id, title: `Act ${id}`, categoryId, weekdays: [2, 4], start: '18:00', end: '19:00', room: '', updatedAt, ...extra });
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
  const live = doc({ events: [milestone('m', 's', T + 100)], subjects: [subject('s', T + 1)] });
  const deleted = doc({ events: [tombstone(milestone('m', 's', T + 100), T + 300)], subjects: [subject('s', T + 1)] });
  assert.equal(typeof byId(merge(live, deleted).events, 'm').deletedAt, 'number');
  assert.equal(typeof byId(merge(deleted, live).events, 'm').deletedAt, 'number');

  const edited = doc({ events: [milestone('m', 's', T + 500, { title: 'editado' })], subjects: [subject('s', T + 1)] });
  const resurrected = byId(merge(deleted, edited).events, 'm');
  assert.equal(resurrected.deletedAt, undefined);
  assert.equal(resurrected.title, 'editado');
  assert.deepEqual(merge(deleted, edited), merge(edited, deleted));
});

test('purga de tombstones a los 90 días (el límite exacto se conserva)', () => {
  const old = tombstone(milestone('old', 's', 1), NOW - RETENTION_MS - 1);
  const edge = tombstone(milestone('edge', 's', 1), NOW - RETENTION_MS);
  const fresh = tombstone(milestone('fresh', 's', 1), NOW - DAY);
  const m = merge(doc({ subjects: [subject('s', 1)], events: [old, edge, fresh] }), emptyDoc());
  assert.deepEqual(m.events.map((x) => x.id).sort(), ['edge', 'fresh']);
});

test('idempotencia: merge(merge(a,b), b) == merge(a,b) y merge(m,m) == m', () => {
  const a = doc({
    subjects: [subject('s', T + 10), subject('t', T + 50)],
    events: [milestone('m1', 's', T + 20), tombstone(milestone('m2', 's', T + 5), T + 30)],
    gymLog: [{ date: '2026-12-01', done: true, updatedAt: T + 40 }],
    prefs: { gymUrl: { value: 'https://a.example/', updatedAt: T + 10 } },
  });
  const b = doc({
    subjects: [subject('s', T + 99, { name: 'otro' })],
    events: [milestone('m1', 's', T + 15), milestone('m3', 's', T + 60)],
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
  const a = doc({ subjects: [subject('s', T + 10, { name: 'A' })], events: [milestone('m', 's', T + 10)] });
  const b = doc({ subjects: [subject('s', T + 20, { name: 'B' })], events: [tombstone(milestone('m', 's', T + 10), T + 25)] });
  const c = doc({ subjects: [subject('s', T + 15, { name: 'C' }), subject('u', T + 5)], events: [milestone('m', 's', T + 30, { title: 'C' })] });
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
    events: [milestone('m', 's', T + 70)],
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
  const old = validateRemoteDoc({ ...emptyDoc(), schemaVersion: 2 });
  assert.ok(!old.ok, 'una versión anterior sin migrar no es válida para validateRemoteDoc');
  const future = validateRemoteDoc({ ...emptyDoc(), schemaVersion: 99 });
  assert.ok(!future.ok);
  assert.match(future.errors[0], /más reciente/);
  const missing = emptyDoc();
  delete missing.events;
  assert.ok(!validateRemoteDoc(missing).ok);
  const missingCats = emptyDoc();
  delete missingCats.categories;
  assert.ok(!validateRemoteDoc(missingCats).ok);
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

test('v3: categorías, actividades y eventos sin asignatura entran en la fusión LWW', () => {
  const a = doc({
    categories: [category('c1', T + 10, { name: 'Local' })],
    activities: [activity('a1', 'c1', T + 10)],
    events: [milestone('e1', null, T + 10, { categoryId: 'c1' })],
  });
  const b = doc({
    categories: [category('c1', T + 20, { name: 'Remota' }), category('c2', T + 5)],
    activities: [activity('a1', 'c1', T + 5, { title: 'vieja' })],
    events: [tombstone(milestone('e1', null, T + 10, { categoryId: 'c1' }), T + 30)],
  });
  const m = merge(a, b);
  assert.equal(byId(m.categories, 'c1').name, 'Remota');
  assert.equal(m.categories.length, 2);
  assert.equal(byId(m.activities, 'a1').title, 'Act a1');
  assert.equal(typeof byId(m.events, 'e1').deletedAt, 'number', 'el borrado posterior gana');
  assert.deepEqual(m, merge(b, a));
  assert.deepEqual(merge(m, a), m);
});

test('v3: un evento sin asignatura no es huérfano; con asignatura inexistente sí', () => {
  const free = merge(doc({ events: [milestone('e', null, T + 1)] }), emptyDoc());
  assert.equal(countLive(free).events, 1);
  const orphan = merge(doc({ events: [milestone('e', 'fantasma', T + 1)] }), emptyDoc());
  assert.equal(countLive(orphan).events, 0);
});

test('v3: borrar una asignatura se lleva sus clases y eventos pero NO eventos sin asignatura ni actividades', () => {
  const deleted = doc({ subjects: [tombstone(subject('s', T + 10), T + 100)] });
  const live = doc({
    subjects: [subject('s', T + 10)],
    categories: [category('c1', T + 1)],
    activities: [activity('a1', 'c1', T + 20)],
    events: [milestone('con', 's', T + 20), milestone('sin', null, T + 20, { categoryId: 'c1' })],
  });
  const m = merge(deleted, live);
  assert.equal(countLive(m).events, 1);
  assert.equal(byId(m.events, 'sin').deletedAt, undefined);
  assert.equal(countLive(m).activities, 1);
  assert.deepEqual(m, merge(live, deleted));
});

test('v3: una excepción de actividad cae si se borra la actividad', () => {
  const x = { id: 'x', date: '2026-12-01', kind: 'cancel', blockId: null, activityId: 'a1', room: '', start: '', end: '', label: '', updatedAt: T + 40 };
  const m = merge(
    doc({ categories: [category('c1', 1)], activities: [tombstone(activity('a1', 'c1', T + 10), T + 100)] }),
    doc({ categories: [category('c1', 1)], activities: [activity('a1', 'c1', T + 10)], exceptions: [x] }),
  );
  assert.equal(countLive(m).exceptions, 0);
  assert.equal(countLive(m).activities, 0);
});

test('v3: borrar una categoría en uso no rompe el documento (los eventos siguen vivos)', () => {
  const m = merge(
    doc({ categories: [tombstone(category('c1', T + 1), T + 50)] }),
    doc({ categories: [category('c1', T + 1)], events: [milestone('e', null, T + 20, { categoryId: 'c1' })] }),
  );
  assert.equal(countLive(m).categories, 0);
  assert.equal(countLive(m).events, 1);
});

test('readRemoteDoc: v3 normal, v2 migrado en memoria y versión futura bloqueada', () => {
  const v3 = readRemoteDoc(JSON.parse(serializeDoc(emptyDoc())));
  assert.deepEqual([v3.ok, v3.migrated, v3.tooNew], [true, false, false]);

  const v2raw = JSON.parse(readFileSync(new URL('./fixtures/v2-remote.json', import.meta.url), 'utf8'));
  const before = JSON.stringify(v2raw);
  const v2 = readRemoteDoc(v2raw);
  assert.deepEqual(v2.errors, []);
  assert.deepEqual([v2.ok, v2.migrated, v2.tooNew, v2.version], [true, true, false, 2]);
  assert.equal(JSON.stringify(v2raw), before, 'no muta la entrada');
  assert.equal(v2.doc.schemaVersion, 3);
  assert.equal(v2.doc.events.length, v2raw.milestones.length);
  assert.equal(v2.doc.events.filter((e) => typeof e.deletedAt === 'number').length, v2raw.milestones.filter((m) => typeof m.deletedAt === 'number').length);
  assert.ok(v2.doc.categories.length >= 8);

  const future = readRemoteDoc({ ...emptyDoc(), schemaVersion: 4 });
  assert.deepEqual([future.ok, future.tooNew, future.version], [false, true, 4]);
  assert.ok(!readRemoteDoc({ ...emptyDoc(), app: 'otra' }).ok);
  assert.ok(!readRemoteDoc(null).ok);
  assert.ok(!readRemoteDoc({ ...v2raw, milestones: undefined }).ok);
});

test('dos dispositivos que migran por separado producen documentos idénticos y se fusionan sin cambios', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v2-remote.json', import.meta.url), 'utf8'));
  const a = readRemoteDoc(structuredClone(raw)).doc;
  const b = readRemoteDoc(structuredClone(raw)).doc;
  assert.ok(docEquals(a, b));
  assert.ok(docEquals(merge(a, b), a));
});

test('una categoría por defecto migrada (sello 0) pierde frente a la edición real y frente al borrado', () => {
  const migrated = readRemoteDoc(JSON.parse(readFileSync(new URL('./fixtures/v2-remote.json', import.meta.url), 'utf8'))).doc;
  const original = byId(migrated.categories, 'cat-exam');
  assert.equal(original.updatedAt, 0);
  const renamed = { ...original, name: 'Parcial', updatedAt: T };
  assert.equal(byId(merge(migrated, doc({ categories: [renamed] })).categories, 'cat-exam').name, 'Parcial');
  const gone = tombstone(original, T);
  assert.equal(typeof byId(merge(migrated, doc({ categories: [gone] })).categories, 'cat-exam').deletedAt, 'number');
});

test('countLive.total no cuenta las categorías por defecto sin tocar (updatedAt 0)', () => {
  const untouched = doc({ categories: [category('cat-exam', 0), category('cat-other', 0)] });
  assert.deepEqual([countLive(untouched).categories, countLive(untouched).total], [2, 0]);
  const edited = doc({ categories: [category('cat-exam', 0), category('mia', T)] });
  assert.equal(countLive(edited).total, 1);
});
