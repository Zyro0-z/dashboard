// Propiedades del merge (CC-022): empates simétricos, tombstones deterministas y propiedades algebraicas con
// documentos referencialmente completos. Port permanente de tmp/merge-fuzz.mjs y tmp/assoc-min.mjs de la auditoría.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, isTombstone, mergeDocs, mergeRecord, stableStringify } from '../js/lib/merge.js';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const M = (a, b, now = NOW) => mergeDocs(a, b, { now });
const same = (a, b) => stableStringify(a) === stableStringify(b);

const subject = (extra = {}) => ({ id: 's1', name: 'n', code: 'c', color: 1, teacher: '', notes: '', term: 'Q1', updatedAt: NOW - 1000, ...extra });
const event = (extra = {}) => ({
  id: 'e1', title: 't', categoryId: 'cat-other', date: '2026-02-01', time: null, endTime: null, place: '', notes: '',
  status: 'pending', subjectId: 's1', weight: 0, grade: null, checklist: [], updatedAt: NOW - 500, ...extra,
});

test('CC-022: empate exacto de updatedAt: merge(a, b) == merge(b, a) y gana el tombstone', () => {
  const a = { ...emptyDoc(), subjects: [subject({ name: 'uno' })] };
  const b = { ...emptyDoc(), subjects: [subject({ name: 'dos' })] };
  assert.ok(same(M(a, b), M(b, a)));
  const dead = { ...emptyDoc(), subjects: [subject({ deletedAt: NOW - 1000 })] };
  assert.equal(isTombstone(M(a, dead).subjects[0]), true);
  assert.equal(isTombstone(M(dead, a).subjects[0]), true);
  assert.deepEqual(mergeRecord({ id: 'x', updatedAt: 5, v: 'a' }, { id: 'x', updatedAt: 5, v: 'a' }), { id: 'x', updatedAt: 5, v: 'a' });
});

test('CC-022: el empate de la URL del gimnasio también es simétrico', () => {
  const a = { ...emptyDoc(), prefs: { gymUrl: { value: 'https://a.example', updatedAt: 7 } } };
  const b = { ...emptyDoc(), prefs: { gymUrl: { value: 'https://b.example', updatedAt: 7 } } };
  assert.ok(same(M(a, b).prefs, M(b, a).prefs));
});

test('CC-022: los tombstones de huérfanos no dependen del reloj de quien fusiona', () => {
  const orphan = { ...emptyDoc(), events: [event({ subjectId: 'fantasma' })] };
  const early = M(orphan, emptyDoc(), NOW);
  const late = M(orphan, emptyDoc(), NOW + 30 * DAY);
  assert.ok(same(early, late));
  assert.equal(isTombstone(early.events[0]), true);
  assert.equal(early.events[0].deletedAt, event().updatedAt, 'se sella con el updatedAt del propio hijo');
});

test('CC-022: hijo de un padre borrado: el tombstone toma el instante del borrado del padre', () => {
  const doc = { ...emptyDoc(), subjects: [subject({ deletedAt: NOW - 2000, updatedAt: NOW - 2000 })], events: [event()] };
  const merged = M(doc, emptyDoc());
  assert.equal(merged.events[0].deletedAt, NOW - 2000);
  assert.equal(merged.events[0].updatedAt, event().updatedAt);
});

// ---------- Propiedades con documentos referencialmente completos ----------

let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (list) => list[Math.floor(rnd() * list.length)];
const S = ['s0', 's1', 's2'];
const B = ['b0', 'b1', 'b2', 'b3'];
const A = ['a0', 'a1'];
const X = ['x0', 'x1', 'x2'];
const E = ['e0', 'e1', 'e2', 'e3', 'e4'];
const C = ['cat-exam', 'cat-other'];

/**
 * Estado verosímil de un universo fijo de ids: TODOS los padres están en el documento y el documento está
 * reconciliado (ningún hijo vivo bajo un padre borrado), como lo deja un dispositivo tras sincronizar o tras
 * borrar en cascada. Un registro tiene la MISMA condición (vivo/borrado) en todos los documentos del universo:
 * lo que varían son sellos y contenido. (Un padre borrado en un documento y «resucitado» en otro hace que el
 * orden de fusión importe para sus hijos ya enterrados: ver el último test.)
 */
const DEAD = new Set(['s2', 'b3', 'a1', 'x2', 'e4']);
// Cada hijo conserva siempre el mismo padre (el contenido varía, la relación no).
const BLOCK_SUBJECT = { b0: 's0', b1: 's1', b2: 's2', b3: 's0' };
const EXCEPTION_TARGET = { x0: { blockId: 'b0', activityId: null }, x1: { blockId: 'b2', activityId: null }, x2: { blockId: null, activityId: 'a0' } };
const EVENT_SUBJECT = { e0: 's0', e1: null, e2: 's2', e3: 's1', e4: null };
function completeDoc() {
  const doc = emptyDoc();
  const stamp = () => NOW - Math.floor(rnd() * 40) * DAY - Math.floor(rnd() * 4) * 1000; // con empates frecuentes
  const make = (record) => {
    const t = stamp();
    return DEAD.has(record.id) ? { ...record, updatedAt: t, deletedAt: t } : { ...record, updatedAt: t };
  };
  for (const id of S) doc.subjects.push(make({ id, name: `n${Math.floor(rnd() * 3)}`, code: 'C', color: 1, teacher: '', notes: '', term: 'Q1' }));
  for (const id of B) doc.blocks.push(make({ id, subjectId: BLOCK_SUBJECT[id], weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' }));
  for (const id of A) doc.activities.push(make({ id, title: `a${Math.floor(rnd() * 3)}`, categoryId: pick(C), weekdays: [1], start: '09:00', end: '10:00', room: '' }));
  for (const id of X) {
    doc.exceptions.push(make({ id, date: '2026-01-05', kind: 'cancel', ...EXCEPTION_TARGET[id], room: '', start: '', end: '', label: '' }));
  }
  for (const id of E) {
    doc.events.push(make({ id, title: `t${Math.floor(rnd() * 3)}`, categoryId: pick(C), date: '2026-02-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: EVENT_SUBJECT[id], weight: 0, grade: null, checklist: [] }));
  }
  return M(doc, emptyDoc());
}

test('CC-022: idempotencia, conmutatividad, asociatividad y convergencia con documentos completos (1 500 casos)', () => {
  const failures = { idem: 0, comm: 0, assoc: 0, conv: 0 };
  for (let i = 0; i < 1500; i++) {
    const a = completeDoc();
    const b = completeDoc();
    const c = completeDoc();
    const ab = M(a, b);
    if (!same(M(ab, b), ab)) failures.idem += 1;
    if (!same(ab, M(b, a))) failures.comm += 1;
    if (!same(M(M(a, b), c), M(a, M(b, c)))) failures.assoc += 1;
    // tres dispositivos sincronizando con la nube en orden aleatorio
    const dev = [a, b, c];
    let cloud = emptyDoc();
    for (let k = 0; k < 9; k++) {
      const d = Math.floor(rnd() * 3);
      dev[d] = M(dev[d], cloud);
      cloud = dev[d];
    }
    for (let d = 0; d < 3; d++) {
      dev[d] = M(dev[d], cloud);
      cloud = dev[d];
    }
    for (let d = 0; d < 3; d++) dev[d] = M(dev[d], cloud);
    if (!(same(dev[0], dev[1]) && same(dev[1], dev[2]))) failures.conv += 1;
  }
  assert.deepEqual(failures, { idem: 0, comm: 0, assoc: 0, conv: 0 });
});

test('CC-022: documentos parciales (hijo sin padre): el resultado no depende del reloj aunque no sea asociativo', () => {
  // Contraejemplo de la auditoría (assoc-min): a = asignatura, b = evento de esa asignatura, c = vacío.
  const a = { ...emptyDoc(), subjects: [subject()] };
  const b = { ...emptyDoc(), events: [event()] };
  const c = emptyDoc();
  const left = M(M(a, b), c);
  assert.equal(isTombstone(left.events[0]), false);
  const right = M(a, M(b, c));
  assert.equal(isTombstone(right.events[0]), true, 'el huérfano se descarta (diseño: hijo sin padre = borrado)');
  assert.ok(same(M(b, c, NOW), M(b, c, NOW + 60 * DAY)), 'pero el tombstone es el mismo se fusione cuando se fusione');
});
