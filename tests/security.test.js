// CC-013 (ids con formato) y CC-033 (sin referente en el enlace externo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateActivity, validateBlock, validateCategory, validateEvent, validateException, validateSubject, isValidId } from '../js/lib/model.js';
import { buildICS } from '../js/lib/ics.js';
import { emptyDoc, validateRemoteDoc } from '../js/lib/merge.js';
import { newId } from '../js/lib/ids.js';

const event = (id) => ({ id, title: 't', categoryId: 'cat-other', date: '2026-02-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: null, weight: 0, grade: null, checklist: [] });
const BAD = ['x\r\nBEGIN:VEVENT', 'a b', 'a;b', 'ñ', 'a'.repeat(65), 'a@b', 'a:b'];

test('CC-013: isValidId acepta los ids que genera la app y rechaza el resto', () => {
  for (const id of [newId('e'), newId('c'), 'seed-x1', 'cat-other', 'a_b-C9']) assert.equal(isValidId(id), true, id);
  for (const id of ['', ...BAD, 5, null]) assert.equal(isValidId(id), false, String(id));
});

test('CC-013: todos los validadores rechazan un id con formato inválido', () => {
  for (const id of BAD) {
    assert.notEqual(validateEvent(event(id)).length, 0, `evento ${JSON.stringify(id)}`);
    assert.notEqual(validateSubject({ id, name: 'A', code: 'A', color: 0, term: 1 }).length, 0, 'asignatura');
    assert.notEqual(validateCategory({ id, name: 'A', color: 'blue', icon: 'tag' }).filter((m) => /identificador/i.test(m)).length, 0, 'categoría');
    assert.ok(validateBlock({ id }).some((m) => /identificador/i.test(m)), 'bloque');
    assert.ok(validateException({ id }).some((m) => /identificador/i.test(m)), 'excepción');
    assert.ok(validateActivity({ id }).some((m) => /identificador/i.test(m)), 'actividad');
  }
  assert.notEqual(validateEvent({ ...event('ok'), checklist: [{ id: 'x\ny', text: 'a', done: false }] }).length, 0, 'checklist');
  assert.deepEqual(validateEvent(event(newId('e'))), []);
});

test('CC-013: un registro remoto con id inyectado se aparta y no llega al .ics', () => {
  const raw = { ...emptyDoc(), events: [event('x\r\nBEGIN:VEVENT'), event('bueno')] };
  const result = validateRemoteDoc(raw, { quarantine: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.doc.events.map((e) => e.id), ['bueno']);
  assert.equal(result.quarantinedCount, 1);
});

test('CC-013: aunque un id malo llegase al exportador, el UID no puede inyectar líneas', () => {
  const ics = buildICS([event('x\r\nBEGIN:VEVENT\r\nSUMMARY:inyectado')]);
  const lines = ics.split('\r\n');
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.equal(lines.filter((l) => l.startsWith('SUMMARY:inyectado')).length, 0);
  assert.ok(lines.some((l) => /^UID:[A-Za-z0-9_-]+@panel-personal$/.test(l)));
});

test('CC-033: los enlaces externos no envían referente y la página tampoco', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /data-role="open-app"[^>]*rel="noopener noreferrer"/);
  assert.match(readFileSync(new URL('../js/ui/share.js', import.meta.url), 'utf8'), /link\.rel = 'noopener noreferrer'/);
});
