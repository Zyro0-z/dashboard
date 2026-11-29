import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, validateBackup } from '../js/lib/backup.js';
import { SCHEMA_VERSION } from '../js/lib/constants.js';
import { generateSeed } from '../js/seed.js';

const now = { date: '2026-11-29', time: '10:00', minutes: 600 };
const seed = () => generateSeed(now);

test('un backup generado desde los datos de ejemplo es válido (ida y vuelta por JSON)', () => {
  const backup = buildBackup(seed(), '2026-11-29T10:00');
  const result = validateBackup(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(result.errors, []);
  assert.ok(result.ok);
  assert.equal(result.counts.subjects, 8);
  assert.equal(backup.schemaVersion, SCHEMA_VERSION);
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
  delete backup.milestones;
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('milestones')));
});

test('detecta referencias rotas e ids duplicados', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  backup.blocks[0].subjectId = 'no-existe';
  backup.milestones[1].id = backup.milestones[0].id;
  backup.exceptions.push({ id: 'zz', date: '2026-12-01', kind: 'cancel', blockId: 'fantasma' });
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('la asignatura no existe')));
  assert.ok(r.errors.some((e) => e.includes('duplicado')));
  assert.ok(r.errors.some((e) => e.includes('el bloque no existe')));
});

test('detecta valores fuera de rango', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  backup.milestones[0].grade = 11;
  backup.milestones[0].weight = 150;
  backup.blocks[0].start = '25:00';
  backup.subjects[0].color = 9;
  backup.prefs.theme = 'neon';
  const r = validateBackup(backup);
  assert.ok(!r.ok);
  assert.ok(r.errors.length >= 4);
});

test('acepta un backup vacío con prefs por defecto', () => {
  const r = validateBackup({
    app: 'dashboard-personal', schemaVersion: 1, exportedAt: 'x',
    subjects: [], blocks: [], exceptions: [], milestones: [], gymRoutine: [], gymLog: [],
  });
  assert.ok(r.ok, r.errors.join('\n'));
  assert.equal(r.data.prefs.theme, 'obsidian');
});

test('no muta el objeto de entrada', () => {
  const backup = JSON.parse(JSON.stringify(buildBackup(seed(), 'x')));
  const copy = JSON.stringify(backup);
  validateBackup(backup);
  assert.equal(JSON.stringify(backup), copy);
});
