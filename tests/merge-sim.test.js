// Simulación basada en modelo (port permanente de tmp/merge-sim.mjs de la auditoría): 3 dispositivos con relojes
// desfasados hacen operaciones reales (con cascada) y sincronizan contra una «nube» en orden aleatorio. Tras sincronizar
// a fondo, todos deben quedar IGUALES y sin hijos vivos con el padre borrado o ausente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDocs, emptyDoc, stableStringify, isTombstone, nextStamp, tombstone } from '../js/lib/merge.js';

const BASE = 1_800_000_000_000, MIN = 60_000, DAY = 86_400_000;
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const M = (a, b, now) => mergeDocs(a, b, { now });
const live = (d, c) => d[c].filter((r) => !isTombstone(r));
let nid = 0;
const newId = (p) => `${p}${nid++}`;

function run(nOps, skewMax, syncProb) {
  const devs = [0, 1, 2].map(() => ({ doc: emptyDoc(), skew: Math.floor((rnd() * 2 - 1) * skewMax) }));
  let cloud = emptyDoc(); let t = BASE;
  const stats = { lostConcurrent: 0, orphans: 0, ops: 0 };
  const clock = (d) => t + d.skew;
  const put = (d, coll, r) => { const old = d.doc[coll].find((x) => x.id === r.id); const rec = { ...r, updatedAt: nextStamp(old, clock(d)) }; delete rec.deletedAt; d.doc[coll] = [...d.doc[coll].filter((x) => x.id !== r.id), rec]; return rec; };
  const kill = (d, coll, id) => { const old = d.doc[coll].find((x) => x.id === id); if (old && !isTombstone(old)) d.doc[coll] = d.doc[coll].map((x) => x.id === id ? tombstone(x, nextStamp(old, clock(d))) : x); };
  for (let i = 0; i < nOps; i++) {
    t += Math.floor(rnd() * 30 * MIN);
    const d = pick(devs); stats.ops++;
    const r = rnd();
    const subjects = live(d.doc, 'subjects'), blocks = live(d.doc, 'blocks'), events = live(d.doc, 'events');
    if (r < 0.12) put(d, 'subjects', { id: newId('s'), name: 'n', code: 'c', color: 1, teacher: '', notes: '', term: 'Q1' });
    else if (r < 0.25 && subjects.length) put(d, 'blocks', { id: newId('b'), subjectId: pick(subjects).id, weekday: 1, start: '09:00', end: '10:00', room: '', type: 'theory' });
    else if (r < 0.5) put(d, 'events', { id: newId('e'), title: 't', categoryId: 'cat-other', date: '2026-02-01', time: null, endTime: null, place: '', notes: '', status: 'pending', subjectId: subjects.length && rnd() < 0.5 ? pick(subjects).id : null, weight: 0, grade: null, checklist: [] });
    else if (r < 0.7 && events.length) { const e = pick(events); put(d, 'events', { ...e, title: 'edit' + i }); }
    else if (r < 0.8 && blocks.length) { const b = pick(blocks); put(d, 'exceptions', { id: newId('x'), date: '2026-01-05', kind: 'cancel', blockId: b.id, activityId: null, room: '', start: '', end: '', label: '' }); }
    else if (r < 0.88 && events.length) kill(d, 'events', pick(events).id);
    else if (r < 0.93 && blocks.length) { const b = pick(blocks); for (const x of live(d.doc, 'exceptions').filter((x) => x.blockId === b.id)) kill(d, 'exceptions', x.id); kill(d, 'blocks', b.id); }
    else if (subjects.length) { const s = pick(subjects); for (const b of blocks.filter((b) => b.subjectId === s.id)) { for (const x of live(d.doc, 'exceptions').filter((x) => x.blockId === b.id)) kill(d, 'exceptions', x.id); kill(d, 'blocks', b.id); } for (const e of events.filter((e) => e.subjectId === s.id)) kill(d, 'events', e.id); kill(d, 'subjects', s.id); }
    if (rnd() < syncProb) { const x = pick(devs); const m = M(x.doc, cloud, t + x.skew); x.doc = m; cloud = m; }
  }
  for (let k = 0; k < 2; k++) for (const x of devs) { const m = M(x.doc, cloud, t + x.skew); x.doc = m; cloud = m; }
  for (const x of devs) x.doc = M(x.doc, cloud, t + x.skew);
  const same = devs.every((x) => stableStringify(x.doc) === stableStringify(devs[0].doc));
  const final = devs[0].doc;
  // invariantes: ningún hijo vivo con padre muerto o ausente
  let orphans = 0;
  const sub = new Map(final.subjects.map((s) => [s.id, s])); const blk = new Map(final.blocks.map((s) => [s.id, s]));
  for (const b of live(final, 'blocks')) if (!sub.get(b.subjectId) || isTombstone(sub.get(b.subjectId))) orphans++;
  for (const e of live(final, 'events')) if (e.subjectId && (!sub.get(e.subjectId) || isTombstone(sub.get(e.subjectId)))) orphans++;
  for (const x of live(final, 'exceptions')) if (!blk.get(x.blockId) || isTombstone(blk.get(x.blockId))) orphans++;
  return { same, orphans };
}

for (const [skew, p] of [[0, 0.3], [2 * MIN, 0.3], [3_600_000, 0.15], [DAY, 0.15]]) {
  test(`simulación de 3 dispositivos: relojes desfasados ±${skew / MIN} min → convergen y sin huérfanos (150 ejecuciones)`, () => {
    seed = 20_261_129 + skew;
    let diverged = 0;
    let orphanRuns = 0;
    for (let i = 0; i < 150; i++) {
      const r = run(80, skew, p);
      if (!r.same) diverged += 1;
      if (r.orphans) orphanRuns += 1;
    }
    assert.deepEqual({ diverged, orphanRuns }, { diverged: 0, orphanRuns: 0 });
  });
}
