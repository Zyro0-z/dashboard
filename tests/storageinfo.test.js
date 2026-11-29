// CC-026: estado de persistencia y fecha de la última copia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backupInfo, persistenceInfo } from '../js/lib/storageinfo.js';
import { ensurePersistence, getPersistence, onPersistence, resetPersistence } from '../js/db/persistence.js';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { loadLastBackup, saveLastBackup } from '../js/db/prefs.js';

test('persistenceInfo: protegido, sin proteger o desconocido', () => {
  assert.deepEqual(persistenceInfo(true), { state: 'persisted', label: 'Protegido' });
  assert.deepEqual(persistenceInfo(false), { state: 'best-effort', label: 'Sin proteger' });
  assert.deepEqual(persistenceInfo(null), { state: 'unknown', label: 'Desconocido' });
});

test('backupInfo: nunca, reciente y antigua (más de 30 días)', () => {
  assert.deepEqual(backupInfo(null, '2026-11-29'), { state: 'none', label: 'Nunca', date: null });
  assert.deepEqual(backupInfo('basura', '2026-11-29'), { state: 'none', label: 'Nunca', date: null });
  assert.equal(backupInfo('2026-11-29T10:00', '2026-11-29').state, 'ok');
  assert.equal(backupInfo('2026-10-30T10:00', '2026-11-29').state, 'ok', '30 días exactos todavía vale');
  const old = backupInfo('2026-10-29T10:00', '2026-11-29');
  assert.deepEqual([old.state, old.label], ['old', '2026-10-29']);
});

test('ensurePersistence: guarda el resultado, avisa y no lanza', async () => {
  resetPersistence();
  const seen = [];
  onPersistence((v) => seen.push(v));
  assert.equal(await ensurePersistence({ persisted: async () => false, persist: async () => true }), true);
  assert.deepEqual(seen, [true]);

  resetPersistence();
  assert.equal(await ensurePersistence({ persisted: async () => false, persist: async () => false }), false);
  resetPersistence();
  assert.equal(await ensurePersistence({ persisted: async () => true }), true);
  resetPersistence();
  assert.equal(await ensurePersistence({ persisted: async () => { throw new Error('x'); } }), null);
  assert.equal(await ensurePersistence(undefined), null);
  assert.equal(getPersistence(), null);
});

test('última copia: se guarda en el dispositivo y solo se acepta con el formato esperado', () => {
  installFakeIndexedDB();
  assert.equal(loadLastBackup(), null);
  saveLastBackup('2026-11-29T10:00');
  assert.equal(loadLastBackup(), '2026-11-29T10:00');
  globalThis.localStorage.setItem('dashboard.lastBackup', 'x\ny');
  assert.equal(loadLastBackup(), null);
});
