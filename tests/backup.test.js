import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, validateBackup } from '../js/lib/backup.js';
import { SCHEMA_VERSION } from '../js/lib/constants.js';
import { generateSeed } from '../js/seed.js';
import { readFileSync } from 'node:fs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

const now = { date: '2026-11-29', time: '10:00', minutes: 600 };
const seed = () => generateSeed(now);

test('un backup generado desde los datos de ejemplo es válido (ida y vuelta por JSON)', () => {
  const backup = buildBackup(seed(), '2026-11-29T10:00');
  const result = validateBackup(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(result.errors, []);
  assert.ok(result.ok);
  assert.equal(result.counts.subjects, 8);
  assert.equal(result.counts.categories, 8);
  assert.equal(result.counts.activities, 2);
  assert.equal(result.migrated, false);
  assert.equal(backup.schemaVersion, SCHEMA_VERSION);
  assert.equal(SCHEMA_VERSION, 4);
});

test('el backup no lleva campos de sincronización ni claves ajenas', () => {
  const stamped = seed();
  stamped.events = stamped.events.map((e) => ({ ...e, updatedAt: 5 }));
  stamped.prefs = { ...stamped.prefs, syncToken: 'secreto' };
  const text = JSON.stringify(buildBackup(stamped, 'x'));
  assert.ok(!text.includes('updatedAt'));
  assert.ok(!text.includes('secreto'));
});

test('rechaza entradas que no son un backup', () => {
  for (const bad of [null, 5, 'x', [], {}]) assert.ok(!validateBackup(bad).ok);
});

test('rechaza otra aplicación y versiones futuras', () => {
  const backup = buildBackup(seed(), 'x');
  assert.ok(!validateBackup({ ...backup, app: 'otra' }).ok);
  const future = validateBackup({ ...backup, schemaVersion: SCHEMA_VERSION + 1 });
  assert.ok(!future.ok);
  assert.match(future.errors[0], /más reciente/);
  assert.ok(!validateBackup({ ...backup, schemaVersion: undefined }).ok);
});

test('rechaza listas ausentes', () => {
  const backup = buildBackup(seed(), 'x');
  delete backup.events;
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('events')));
});

test('detecta referencias rotas e ids duplicados', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  backup.blocks[0].subjectId = 'no-existe';
  backup.events[1].id = backup.events[0].id;
  backup.events[2].categoryId = 'cat-borrada';
  backup.activities[0].categoryId = 'cat-borrada';
  backup.exceptions.push({ id: 'zz', date: '2026-12-01', kind: 'cancel', blockId: 'fantasma' });
  backup.exceptions.push({ id: 'zy', date: '2026-12-01', kind: 'cancel', activityId: 'fantasma' });
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('la asignatura no existe')));
  assert.ok(r.errors.some((e) => e.includes('duplicado')));
  assert.ok(r.errors.some((e) => e.includes('la clase no existe')));
  assert.ok(r.errors.some((e) => e.includes('la actividad no existe')));
  assert.ok(r.errors.some((e) => e.includes('la categoría no existe')));
});

test('detecta valores fuera de rango', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  backup.events[0].grade = 11;
  backup.events[0].weight = 150;
  backup.categories[0].color = 13;
  backup.blocks[0].start = '25:00';
  backup.subjects[0].color = 9;
  backup.prefs.theme = 'neon';
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.length >= 4);
});

test('acepta un backup vacío con prefs por defecto', () => {
  const r = validateBackup({
    app: 'dashboard-personal', schemaVersion: 4, exportedAt: 'x',
    subjects: [], blocks: [], activities: [], exceptions: [], events: [], categories: [], gymRoutine: [], gymLog: [],
    templates: [], examPeriods: [], attendance: [], archives: [],
  });
  assert.ok(r.ok, r.errors.join('\n'));
  assert.equal(r.data.prefs.theme, 'obsidian');
});

test('backup legado v1 (hitos con tipo fijo): se migra al importar sin perder nada', () => {
  const legacy = fixture('v1-backup.json');
  const before = JSON.stringify(legacy);
  const r = validateBackup(legacy);
  assert.deepEqual(r.errors, []);
  assert.ok(r.ok);
  assert.equal(r.migrated, true);
  assert.equal(JSON.stringify(legacy), before, 'no muta la entrada');
  // Todos los hitos pasan a eventos con la categoría equivalente y el resto de campos intactos.
  assert.equal(r.data.events.length, legacy.milestones.length);
  const byId = new Map(r.data.events.map((e) => [e.id, e]));
  for (const m of legacy.milestones) {
    const e = byId.get(m.id);
    assert.equal(e.categoryId, `cat-${m.type}`);
    for (const key of ['title', 'date', 'time', 'status', 'subjectId', 'weight', 'grade']) assert.deepEqual(e[key], m[key] ?? null, key);
    assert.deepEqual(e.checklist, m.checklist);
  }
  assert.equal(r.data.categories.length, 8);
  assert.deepEqual(r.data.activities, []);
  assert.equal(r.counts.blocks, legacy.blocks.length);
  assert.equal(r.counts.exceptions, legacy.exceptions.length);
  assert.equal(r.counts.gymLog, legacy.gymLog.length);
});

test('un backup legado v2 se trata igual que el v1 y una versión desconocida pide actualizar', () => {
  const legacy = { ...fixture('v1-backup.json'), schemaVersion: 2 };
  assert.ok(validateBackup(legacy).ok);
  const future = validateBackup({ ...fixture('v1-backup.json'), schemaVersion: 5 });
  assert.ok(!future.ok);
  assert.match(future.errors[0], /Actualiza la app/);
});

test('backup legado con una lista ausente se rechaza citando la lista legada', () => {
  const legacy = fixture('v1-backup.json');
  delete legacy.milestones;
  const r = validateBackup(legacy);
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('milestones')));
});

test('no muta el objeto de entrada', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  const copy = JSON.stringify(backup);
  validateBackup(backup);
  assert.equal(JSON.stringify(backup), copy);
});

test('snapshotToBackup: copia previa a la migración → backup del formato anterior, importable, sin tombstones', async () => {
  const { snapshotToBackup, validateBackup } = await import('../js/lib/backup.js');
  const state = {
    subjects: [{ id: 's1', name: 'A', code: 'A', color: 1, teacher: '', notes: '', term: 'Q1', updatedAt: 5 }],
    blocks: [], activities: [], exceptions: [], gymRoutine: [], gymLog: [],
    categories: [{ id: 'cat-exam', name: 'Examen', color: 1, icon: 'cat-examen', emphasis: 'high', graded: true, order: 0, updatedAt: 1 }],
    events: [
      { id: 'e1', title: 'Vivo', categoryId: 'cat-exam', date: '2031-05-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [], updatedAt: 9 },
      { id: 'e2', title: 'Borrado', categoryId: 'cat-exam', date: '2031-05-02', deletedAt: 10, updatedAt: 10 },
    ],
  };
  const entry = { key: 'preMigrationBackup', fromVersion: 3, createdAt: 1, counts: {}, json: JSON.stringify(state) };
  const backup = snapshotToBackup(entry, '2026-11-29T10:00');
  assert.equal(backup.schemaVersion, 3);
  assert.deepEqual(backup.events.map((e) => e.id), ['e1'], 'sin tombstones');
  assert.ok(!('updatedAt' in backup.subjects[0]), 'sin campos de sincronización');
  const check = validateBackup(JSON.parse(JSON.stringify(backup)));
  assert.equal(check.ok, true, check.errors.join('; '));
  assert.equal(check.migrated, true);
  assert.equal(check.data.events[0].repeat, null);
  assert.equal(snapshotToBackup({ fromVersion: 3, json: 'no es json' }, 'x'), null);
  assert.equal(snapshotToBackup(null, 'x'), null);
});
