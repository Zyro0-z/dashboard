// Migración v3 → v4 sobre datos v3 REALES (fixtures generadas por la app v3): sin pérdida, determinista y atómica.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { buildV3Database } from './helpers/v3-db.js';
import { migrateBackupToV4, migrateDocToV4, migrateDocV3ToV4, migrateStateV3ToV4 } from '../js/lib/migrate.js';
import { validateBackup } from '../js/lib/backup.js';
import { readRemoteDoc, validateRemoteDoc, mergeDocs, docEquals } from '../js/lib/merge.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const V3 = ['subjects', 'blocks', 'activities', 'exceptions', 'events', 'categories', 'gymRoutine', 'gymLog'];

test('la fixture v3 es de verdad v3: sin campos v4 y con tombstones', () => {
  const state = fixture('v3-state.json');
  assert.deepEqual(Object.keys(state).sort(), [...V3].sort());
  for (const e of state.events) assert.equal('endDate' in e || 'repeat' in e, false);
  assert.ok(Object.values(state).some((list) => list.some((r) => typeof r.deletedAt === 'number')));
});

test('estado v3 → v4 sin pérdida: mismos registros, ids y sellos; solo campos nuevos neutros', () => {
  const state = fixture('v3-state.json');
  const before = JSON.stringify(state);
  const out = migrateStateV3ToV4(state);
  assert.equal(JSON.stringify(state), before, 'no muta la entrada');
  for (const name of V3) {
    assert.equal(out[name].length, state[name].length, name);
    out[name].forEach((record, i) => {
      const original = state[name][i];
      for (const [key, value] of Object.entries(original)) assert.deepEqual(record[key], value, `${name}[${i}].${key}`);
    });
  }
  for (const e of out.events) assert.deepEqual([e.endDate, e.repeat], [null, null]);
  for (const x of out.exceptions) assert.deepEqual([x.eventId, x.toDate], [null, null]);
  for (const name of ['templates', 'examPeriods', 'attendance', 'archives']) assert.deepEqual(out[name], []);
});

test('es idempotente', () => {
  const once = migrateStateV3ToV4(fixture('v3-state.json'));
  assert.deepEqual(migrateStateV3ToV4(once), once);
});

test('documento remoto v3 → v4: válido para el motor y readRemoteDoc lo marca como migrado', () => {
  const raw = fixture('v3-remote.json');
  const before = JSON.stringify(raw);
  const doc = migrateDocV3ToV4(raw);
  assert.equal(doc.schemaVersion, 4);
  assert.deepEqual(doc.prefs, raw.prefs);
  assert.deepEqual(validateRemoteDoc(JSON.parse(JSON.stringify(doc))).errors, []);
  const read = readRemoteDoc(raw);
  assert.deepEqual([read.ok, read.migrated, read.tooNew, read.version], [true, true, false, 3]);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(read.doc.events.length, raw.events.length);
  assert.equal(read.quarantinedCount, 0);
});

test('dos dispositivos que migran por separado producen lo mismo y se fusionan sin cambios', () => {
  const a = readRemoteDoc(fixture('v3-remote.json')).doc;
  const b = readRemoteDoc(fixture('v3-remote.json')).doc;
  assert.ok(docEquals(a, b));
  assert.ok(docEquals(mergeDocs(a, b, { now: 1_800_000_000_000 }), a));
});

test('un v2 remoto sigue migrando hasta v4 (cadena v2 → v3 → v4)', () => {
  const raw = fixture('v2-remote.json');
  const doc = migrateDocToV4(raw);
  assert.equal(doc.schemaVersion, 4);
  assert.equal(doc.events.length, raw.milestones.length);
  assert.deepEqual(validateRemoteDoc(JSON.parse(JSON.stringify(doc))).errors, []);
});

test('backups v1, v2 y v3 se migran al importar', () => {
  const v3 = fixture('v3-backup.json');
  const r3 = validateBackup(v3);
  assert.deepEqual(r3.errors, []);
  assert.ok(r3.ok && r3.migrated);
  assert.equal(r3.counts.events, v3.events.length);
  assert.equal(r3.data.events.every((e) => e.endDate === null && e.repeat === null), true);
  assert.deepEqual(r3.data.templates, []);
  const r1 = validateBackup(fixture('v1-backup.json'));
  assert.ok(r1.ok && r1.migrated);
  assert.equal(migrateBackupToV4(fixture('v1-backup.json')).schemaVersion, 4);
  assert.ok(validateBackup({ ...fixture('v1-backup.json'), schemaVersion: 2 }).ok);
});

// ---------- IndexedDB ----------

const idb = installFakeIndexedDB();
const db = await import('../js/db/db.js');
const repo = await import('../js/db/repo.js');
const store = await import('../js/state/store.js');

beforeEach(() => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
});

test('IndexedDB v3 real → v4: todos los registros intactos, stores nuevos y snapshot previo', async () => {
  const state = fixture('v3-state.json');
  await buildV3Database(state);
  await store.init();
  const raw = await repo.loadAllRaw();
  for (const name of V3) {
    const expected = new Map(migrateStateV3ToV4(state)[name].map((r) => [r.id ?? r.weekday ?? r.date, r]));
    assert.equal(raw[name].length, expected.size, name);
    for (const record of raw[name]) assert.deepEqual(record, expected.get(record.id ?? record.weekday ?? record.date), name);
  }
  const conn = await db.openDB();
  for (const name of db.ALL_STORES) assert.ok(conn.objectStoreNames.contains(name), name);
  assert.equal(conn.version, 4);
  const snap = await repo.readPreMigrationBackup();
  assert.equal(snap.fromVersion, 3);
  assert.deepEqual(JSON.parse(snap.json), state, 'el snapshot es el estado v3 exacto');
  assert.equal(snap.counts.events, state.events.length);
});

test('una migración fallida no deja nada a medias: los datos v3 siguen intactos', async () => {
  const state = fixture('v3-state.json');
  await buildV3Database(state);
  idb.faults.put = (storeName) => (storeName === 'events' ? new DOMException('lleno', 'QuotaExceededError') : null);
  await assert.rejects(() => db.openDB());
  assert.equal(idb.dbs.get('dashboard').version, 3);
  assert.equal(idb.dump('dashboard', 'events').length, state.events.length);
  assert.equal(idb.dump('dashboard', 'events').some((e) => 'endDate' in e), false);
});

test('si ya había una copia previa sin sincronizar (v2→v3) se conserva junto a la nueva', async () => {
  const state = fixture('v3-state.json');
  await buildV3Database(state, { meta: [{ key: 'preMigrationBackup', fromVersion: 2, createdAt: 5, counts: {}, json: '{}' }] });
  await store.init();
  const all = await repo.listPreMigrationBackups();
  assert.deepEqual(all.map((b) => [b.key, b.fromVersion]).sort(), [['preMigrationBackup', 3], ['preMigrationBackup.2', 2]]);
  await repo.clearPreMigrationBackup();
  assert.deepEqual(await repo.listPreMigrationBackups(), []);
});

test('base vacía v0 → v4 no crea snapshot y deja todos los stores', async () => {
  await store.init();
  assert.equal(await repo.readPreMigrationBackup(), null);
  assert.equal((await db.openDB()).version, 4);
});
