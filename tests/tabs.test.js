// Dos pestañas (CC-005) y excepciones duplicadas (CC-031).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { changedSince } from '../js/lib/merge.js';
import { findDuplicateException } from '../js/lib/model.js';
import { createTabSync } from '../js/state/tabsync.js';

test('CC-005: changedSince detecta un registro cambiado, ignora tombstones y registros nuevos', () => {
  assert.equal(changedSince(10, { id: 'a', updatedAt: 10 }), false);
  assert.equal(changedSince(10, { id: 'a', updatedAt: 20 }), true);
  assert.equal(changedSince(undefined, undefined), false);
  assert.equal(changedSince(10, { id: 'a', updatedAt: 30, deletedAt: 30 }), false);
  assert.equal(changedSince(undefined, { id: 'a', updatedAt: 5 }), true);
});

test('CC-005: una pestaña avisa a la otra y no a sí misma', async () => {
  let calledA = 0;
  const done = Promise.withResolvers();
  const a = createTabSync({ name: 'test-tabs', onChange: () => (calledA += 1) });
  const b = createTabSync({ name: 'test-tabs', onChange: () => done.resolve() });
  a.notify();
  await done.promise;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calledA, 0);
  a.close();
  b.close();
});

test('CC-005: sin BroadcastChannel no hace nada ni falla', () => {
  const tabs = createTabSync({ onChange() {}, Channel: null });
  assert.equal(tabs.supported, false);
  tabs.notify();
  tabs.close();
});

test('CC-031: findDuplicateException por clase/actividad y día', () => {
  const list = [
    { id: 'x1', date: '2026-05-04', kind: 'cancel', blockId: 'b1', activityId: null },
    { id: 'x2', date: '2026-05-04', kind: 'move', blockId: null, activityId: 'a1' },
    { id: 'h1', date: '2026-05-04', kind: 'holiday', blockId: null, activityId: null },
  ];
  assert.equal(findDuplicateException(list, { id: 'new', date: '2026-05-04', kind: 'move', blockId: 'b1', activityId: null })?.id, 'x1');
  assert.equal(findDuplicateException(list, { id: 'new', date: '2026-05-04', kind: 'cancel', blockId: null, activityId: 'a1' })?.id, 'x2');
  assert.equal(findDuplicateException(list, { id: 'x1', date: '2026-05-04', kind: 'cancel', blockId: 'b1', activityId: null }), null, 'no es duplicado de sí misma');
  assert.equal(findDuplicateException(list, { id: 'new', date: '2026-05-05', kind: 'cancel', blockId: 'b1', activityId: null }), null);
  assert.equal(findDuplicateException(list, { id: 'new', date: '2026-05-04', kind: 'holiday', blockId: null, activityId: null }), null);
});
