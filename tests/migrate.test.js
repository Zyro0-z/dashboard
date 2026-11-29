import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPreMigrationBackup, countRecords, defaultCategoryRecords, migrateDocToV4, migrateDocV2ToV3, migrateStateV2ToV3, milestoneToEvent } from '../js/lib/migrate.js';
import { DEFAULT_CATEGORIES, LEGACY_TYPE_TO_CATEGORY } from '../js/lib/constants.js';
import { validateEvent, validateCategory } from '../js/lib/model.js';
import { validateRemoteDoc } from '../js/lib/merge.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const v2 = () => fixture('v2-state.json');

test('la fixture v2 tiene la forma exacta de los datos reales (sin campos v3)', () => {
  const state = v2();
  assert.deepEqual(Object.keys(state).sort(), ['blocks', 'exceptions', 'gymLog', 'gymRoutine', 'milestones', 'subjects']);
  for (const m of state.milestones) {
    assert.ok(['exam', 'delivery', 'work', 'defense'].includes(m.type));
    assert.equal(m.categoryId, undefined);
    assert.equal(typeof m.updatedAt, 'number');
  }
  assert.ok(state.milestones.some((m) => typeof m.deletedAt === 'number'), 'incluye tombstones');
});

test('migración v2 → v3 sin pérdida: mismos registros, mismos ids, mismos sellos', () => {
  const state = v2();
  const before = JSON.stringify(state);
  const out = migrateStateV2ToV3(state);
  assert.equal(JSON.stringify(state), before, 'no muta la entrada');

  for (const name of ['subjects', 'blocks', 'exceptions', 'gymRoutine', 'gymLog']) {
    assert.deepEqual(out[name], state[name], `${name} intacto (incluidos tombstones)`);
  }
  assert.equal(out.events.length, state.milestones.length);
  assert.deepEqual(out.activities, []);

  const byId = new Map(out.events.map((e) => [e.id, e]));
  for (const m of state.milestones) {
    const e = byId.get(m.id);
    assert.ok(e, `existe ${m.id}`);
    assert.equal(e.type, undefined, 'ya no hay tipo');
    assert.equal(e.categoryId, LEGACY_TYPE_TO_CATEGORY[m.type]);
    assert.equal(e.updatedAt, m.updatedAt);
    assert.equal(e.deletedAt, m.deletedAt);
    for (const key of ['title', 'date', 'time', 'status', 'subjectId', 'weight', 'grade']) assert.deepEqual(e[key], m[key], `${m.id}.${key}`);
    assert.deepEqual(e.checklist, m.checklist);
    assert.equal(e.endTime, null);
    assert.equal(e.place, '');
    assert.equal(e.notes, '');
  }
});

test('los eventos migrados vivos son válidos y cada categoría referenciada existe', () => {
  const out = migrateStateV2ToV3(v2());
  const ids = new Set(out.categories.map((c) => c.id));
  for (const e of out.events) {
    assert.ok(ids.has(e.categoryId), e.categoryId);
    if (e.deletedAt === undefined) assert.deepEqual(validateEvent(e), [], e.id);
  }
  for (const c of out.categories) assert.deepEqual(validateCategory(c), [], c.id);
});

test('categorías por defecto: 8, ids fijos, sello 0, deterministas entre dispositivos', () => {
  const a = migrateStateV2ToV3(v2()).categories;
  const b = migrateStateV2ToV3(v2()).categories;
  assert.deepEqual(a, b);
  assert.equal(a.length, DEFAULT_CATEGORIES.length);
  assert.ok(a.every((c) => c.updatedAt === 0));
  assert.deepEqual(a.map((c) => c.id), ['cat-exam', 'cat-delivery', 'cat-work', 'cat-defense', 'cat-medical', 'cat-driving', 'cat-personal', 'cat-other']);
  assert.deepEqual(defaultCategoryRecords(), a);
  const emphasis = Object.fromEntries(a.map((c) => [c.id, [c.emphasis, c.graded]]));
  assert.deepEqual(emphasis['cat-exam'], ['high', true]);
  assert.deepEqual(emphasis['cat-defense'], ['high', true]);
  assert.deepEqual(emphasis['cat-delivery'], ['normal', true]);
  assert.deepEqual(emphasis['cat-medical'], ['normal', false]);
});

test('es idempotente y respeta categorías ya existentes', () => {
  const once = migrateStateV2ToV3(v2());
  const custom = { ...once.categories[0], name: 'Parcial', updatedAt: 99 };
  const twice = migrateStateV2ToV3({ ...once, categories: [custom, ...once.categories.slice(1)], milestones: [] });
  assert.equal(twice.categories.length, 8);
  assert.equal(twice.categories.find((c) => c.id === custom.id).name, 'Parcial');
  assert.equal(twice.events.length, once.events.length);
});

test('hito con tipo desconocido pasa a «Otro» y un estado vacío migra sin errores', () => {
  assert.equal(milestoneToEvent({ id: 'x', type: 'raro', title: 't', date: '2026-01-01', time: null, status: 'pending', weight: 0, grade: null, checklist: [], updatedAt: 1 }).categoryId, 'cat-other');
  const empty = migrateStateV2ToV3({});
  assert.equal(empty.events.length, 0);
  assert.equal(empty.categories.length, 8);
});

test('documento remoto v2 → v3 conserva el contenido y es válido para el motor', () => {
  const raw = fixture('v2-remote.json');
  const doc = migrateDocV2ToV3(raw);
  assert.equal(doc.schemaVersion, 3);
  assert.equal(doc.events.length, raw.milestones.length);
  assert.equal(doc.milestones, undefined);
  assert.deepEqual(doc.prefs, raw.prefs);
  const check = validateRemoteDoc(JSON.parse(JSON.stringify(migrateDocToV4(doc))));
  assert.deepEqual(check.errors, []);
  assert.ok(check.ok);
});

test('snapshot previo: JSON con el estado exacto y recuento por store', () => {
  const state = v2();
  const snap = buildPreMigrationBackup(state, { fromVersion: 2, createdAt: 123 });
  assert.equal(snap.key, 'preMigrationBackup');
  assert.equal(snap.fromVersion, 2);
  assert.deepEqual(JSON.parse(snap.json), state);
  assert.deepEqual(snap.counts, countRecords(state));
  assert.equal(snap.counts.milestones, 25);
  assert.equal(snap.counts.subjects, 8);
});
