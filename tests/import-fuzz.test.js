// Fuzz determinista: ningún backup ni documento remoto mal formado puede lanzar una excepción (CC-002).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBackup, validateBackup } from '../js/lib/backup.js';
import { readRemoteDoc } from '../js/lib/merge.js';
import { migrateStateV2ToV3 } from '../js/lib/migrate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const v1 = load('v1-backup.json');
const v2state = load('v2-state.json');
const v2remote = load('v2-remote.json');
const v3 = buildBackup(
  { ...migrateStateV2ToV3({ ...v2state }), prefs: { theme: 'obsidian', activeTerm: 'Q1', gymUrl: '', targets: [7, 9] } },
  'x',
);

let seed = 5;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const WEIRD = [null, undefined, 0, -1, 1e308, NaN, '', 'x'.repeat(5000), [], {}, [null], true, '__proto__', 'a\u0000b', '\uD800'];

function mutate(original) {
  const copy = structuredClone(original);
  const paths = [];
  (function walk(x) {
    if (x && typeof x === 'object') for (const k of Object.keys(x)) { paths.push([x, k]); walk(x[k]); }
  })(copy);
  for (let i = 0; i < 1 + Math.floor(rnd() * 3); i++) {
    const [parent, key] = paths[Math.floor(rnd() * paths.length)];
    parent[key] = WEIRD[Math.floor(rnd() * WEIRD.length)];
  }
  return copy;
}

for (const [name, base, fn] of [['backup v1', v1, validateBackup], ['documento remoto v2', v2remote, readRemoteDoc], ['backup v3', v3, validateBackup]]) {
  test(`CC-002: ${name}: 2 000 variantes corruptas no lanzan y los válidos siguen aceptándose`, () => {
    let accepted = 0;
    for (let i = 0; i < 2000; i++) {
      const result = fn(mutate(base));
      assert.equal(typeof result.ok, 'boolean');
      if (result.ok) accepted += 1;
    }
    assert.ok(accepted > 100, `se aceptan variantes inocuas (${accepted})`);
    assert.equal(fn(structuredClone(base)).ok, true, 'el original sigue siendo válido');
  });
}

test('CC-002: elementos nulos o no objeto dan un error de validación legible', () => {
  const broken = structuredClone(v3);
  broken.events = [null];
  const result = validateBackup(broken);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /elemento 1 no es un objeto/);
  const legacy = structuredClone(v1);
  legacy.milestones = [null, 5];
  assert.equal(validateBackup(legacy).ok, false);
  const remote = structuredClone(v2remote);
  remote.milestones = [undefined];
  assert.equal(readRemoteDoc(remote).ok, false);
});
