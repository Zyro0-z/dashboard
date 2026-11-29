// Cobertura honesta (CC-020): cada archivo de js/ o se importa aquí (y por tanto cuenta en la cobertura, tenga o no
// tests propios) o está en la lista de «solo navegador» con su motivo. Un archivo nuevo sin clasificar rompe el test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../js/', import.meta.url).pathname;

/** Scripts con efectos al cargarse (tocan window/document al arrancar): solo se ejercitan en el navegador (tests/browser). */
const BROWSER_ONLY = new Map([
  ['boot-guard.js', 'script clásico que usa window/document al cargarse'],
  ['boot-theme.js', 'script clásico que aplica el tema antes de pintar'],
  ['main.js', 'arranque: instala la app en document al importarse'],
]);

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : name.endsWith('.js') ? [path] : [];
});

test('todos los módulos de js/ se importan sin errores en Node, salvo los de solo navegador listados', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
  const files = walk(root).map((path) => relative(root, path)).sort();
  assert.ok(files.length > 50, 'se encontraron los módulos');
  const failures = [];
  for (const file of files) {
    if (BROWSER_ONLY.has(file)) continue;
    try {
      await import(pathToFileURL(join(root, file)).href);
    } catch (error) {
      failures.push(`${file}: ${error.message}`);
    }
  }
  assert.deepEqual(failures, [], 'si un módulo nuevo necesita el navegador al importarse, añádelo a BROWSER_ONLY con su motivo');
  for (const file of BROWSER_ONLY.keys()) assert.ok(files.includes(file), `${file} ya no existe: quítalo de la lista`);
});
