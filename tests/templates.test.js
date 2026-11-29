// CC-043: duplicar eventos y plantillas.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { duplicateEvent, eventFromTemplate, sortTemplates, templateFromEvent } from '../js/lib/templates.js';
import { validateEvent, validateTemplate } from '../js/lib/model.js';

const ev = (extra = {}) => ({
  id: 'e1', title: 'Examen', categoryId: 'cat-exam', date: '2026-05-01', endDate: '2026-05-02', time: '09:00', endTime: '11:00', repeat: null, place: 'Aula 1',
  notes: 'nota', status: 'done', subjectId: 's1', weight: 30, grade: 7, checklist: [{ id: 'c1', text: 'Repasar', done: true }], ...extra,
});

test('duplicar: id nuevo, pendiente, sin nota, subtareas sin marcar y todo lo demás igual', () => {
  const copy = duplicateEvent(ev(), { id: 'e2' });
  assert.deepEqual(validateEvent(copy), []);
  assert.deepEqual([copy.id, copy.status, copy.grade, copy.date, copy.endDate, copy.time, copy.place, copy.weight, copy.subjectId], ['e2', 'pending', null, '2026-05-01', '2026-05-02', '09:00', 'Aula 1', 30, 's1']);
  assert.deepEqual(copy.checklist.map((c) => [c.text, c.done]), [['Repasar', false]]);
  assert.notEqual(copy.checklist[0].id, 'c1');
  assert.equal(duplicateEvent(ev(), { id: 'e3', date: '2026-06-01' }).date, '2026-06-01');
  assert.equal(duplicateEvent(ev(), { id: 'e4', date: null }).time, null, 'sin fecha no conserva la hora');
});

test('duplicar una ocurrencia duplica el evento base, no la instancia', () => {
  const base = ev({ repeat: { freq: 'weekly', every: 1, until: null } });
  const instance = { ...base, date: '2026-05-08', occurrence: { base, baseDate: '2026-05-08', recurring: true } };
  assert.equal(duplicateEvent(instance, { id: 'e5' }).date, '2026-05-01');
});

test('plantilla: título, categoría, hora y lugar; evento desde plantilla en la fecha elegida', () => {
  const tpl = templateFromEvent(ev(), { id: 't1' });
  assert.deepEqual(tpl, { id: 't1', title: 'Examen', categoryId: 'cat-exam', time: '09:00', endTime: '11:00', place: 'Aula 1' });
  assert.deepEqual(validateTemplate(tpl), []);
  const made = eventFromTemplate(tpl, { id: 'e9', date: '2026-07-07' });
  assert.deepEqual(validateEvent(made), []);
  assert.deepEqual([made.title, made.date, made.time, made.endTime, made.place, made.status, made.notes, made.weight], ['Examen', '2026-07-07', '09:00', '11:00', 'Aula 1', 'pending', '', 0]);
  assert.ok(validateTemplate({ ...tpl, title: '' }).length);
  assert.ok(validateTemplate({ ...tpl, time: null, endTime: '10:00' }).length);
});

test('orden por título', () => {
  assert.deepEqual(sortTemplates([{ id: 'b', title: 'b' }, { id: 'a', title: 'Árbol' }, { id: 'c', title: 'a' }]).map((t) => t.id), ['c', 'a', 'b']);
});

// ---------- store ----------

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('guardar y borrar plantillas (con deshacer); borrar una categoría las recoloca', async () => {
  await store.saveTemplate(templateFromEvent(ev(), { id: 't1' }));
  assert.equal(store.state.templates.length, 1);
  const undo = await store.deleteTemplate('t1');
  assert.equal(store.state.templates.length, 0);
  await undo();
  assert.equal(store.state.templates.length, 1);
  await store.saveCategory({ id: 'cat-x', name: 'X', icon: 'cat-otro', color: 1, emphasis: 'normal', graded: false, order: 20 });
  await store.saveTemplate({ ...templateFromEvent(ev(), { id: 't2' }), categoryId: 'cat-x' });
  await store.deleteCategory('cat-x', 'cat-other');
  assert.equal(store.state.templates.find((t) => t.id === 't2').categoryId, 'cat-other');
});
