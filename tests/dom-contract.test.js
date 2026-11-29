// Verifica que el JS solo usa ids, data-role y plantillas que existen en index.html,
// que el sprite contiene todos los iconos usados, y que el JS cumple las reglas de desacoplamiento visual.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(join(root, 'index.html'), 'utf8');
const sprite = readFileSync(join(root, 'assets/icons.svg'), 'utf8');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const jsFiles = walk(join(root, 'js')).filter((f) => f.endsWith('.js'));
const sources = jsFiles.map((file) => ({ file: file.replace(root, ''), text: readFileSync(file, 'utf8') }));

const idsInHtml = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const rolesInHtml = new Set([...html.matchAll(/data-role="([^"]+)"/g)].map((m) => m[1]));
const iconsInSprite = new Set([...sprite.matchAll(/<symbol id="icon-([^"]+)"/g)].map((m) => m[1]));

test('todo byId("…") literal existe en index.html', () => {
  const missing = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/byId\('([^']+)'\)/g)) if (!idsInHtml.has(m[1])) missing.push(`${file}: #${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test('todo role/roles/setText literal existe como data-role en index.html', () => {
  const missing = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/\b(?:role|roles|setText)\(\s*[^,()]+(?:\([^)]*\))?\s*,\s*'([^']+)'/g)) {
      if (!rolesInHtml.has(m[1])) missing.push(`${file}: data-role="${m[1]}"`);
    }
  }
  assert.deepEqual(missing, []);
});

test('toda plantilla clonada existe y tiene un raíz con data-role', () => {
  const missing = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/clone\('([^']+)'(?:,\s*'([^']+)')?\)/g)) {
      const [, id, rootRole = 'root'] = m;
      const tpl = html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)</template>`));
      if (!tpl) missing.push(`${file}: <template id="${id}"> no existe`);
      else if (!tpl[1].includes(`data-role="${rootRole}"`)) missing.push(`${file}: ${id} sin data-role="${rootRole}"`);
    }
  }
  assert.deepEqual(missing, []);
});

test('todo icono usado (HTML y JS) existe en el sprite', () => {
  const used = new Set([...html.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]).filter(Boolean));
  for (const { text } of sources) {
    for (const m of text.matchAll(/'(type-(?:theory|practice|lab)|status-(?:pending|progress|done)|tab-[a-z]+|exam|delivery|work|defense|gym|rest|holiday|cancelled|moved|check)'/g)) {
      used.add(m[1]);
    }
  }
  const missing = [...used].filter((name) => !iconsInSprite.has(name));
  assert.deepEqual(missing, []);
});

test('ids de index.html son únicos', () => {
  const all = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const duplicated = all.filter((id, i) => all.indexOf(id) !== i);
  assert.deepEqual(duplicated, []);
});

test('JS sin new Date() fuera del reloj, sin toISOString, sin alert/confirm/prompt', () => {
  const problems = [];
  for (const { file, text } of sources) {
    const code = text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    if (/new Date\(/.test(code) && !file.endsWith('lib/clock.js')) problems.push(`${file}: new Date()`);
    if (/Date\.now\(/.test(code) && !file.endsWith('lib/clock.js')) problems.push(`${file}: Date.now()`);
    if (/toISOString\(/.test(code)) problems.push(`${file}: toISOString()`);
    if (/\b(?:alert|confirm|prompt)\(/.test(code.replace(/confirmDialog\(/g, ''))) problems.push(`${file}: diálogo nativo`);
  }
  assert.deepEqual(problems, []);
});

test('JS sin estilos estéticos ni navegación estructural del DOM', () => {
  const problems = [];
  for (const { file, text } of sources) {
    const code = text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    if (/\.style\.(?!setProperty)\w+\s*=/.test(code)) problems.push(`${file}: style.* asignado`);
    if (/style\.cssText|setAttribute\(\s*['"]style/.test(code)) problems.push(`${file}: estilo inline`);
    if (/\.(?:firstElementChild|lastElementChild|firstChild|lastChild|nextSibling|previousSibling|nextElementSibling|previousElementSibling|parentElement|parentNode|children|childNodes)\b/.test(code)) {
      problems.push(`${file}: navegación estructural`);
    }
    if (/\.classList\b|\.className\b/.test(code)) problems.push(`${file}: manipula clases`);
    // setProperty solo con custom properties (--nombre).
    for (const m of code.matchAll(/setProperty\(\s*(['"`])([^'"`]+)\1/g)) {
      if (!m[2].startsWith('--')) problems.push(`${file}: setProperty('${m[2]}')`);
    }
  }
  assert.deepEqual(problems, []);
});

test('rutas relativas: sin "/" absoluta en HTML, manifest, sw ni imports', () => {
  const manifest = readFileSync(join(root, 'manifest.json'), 'utf8');
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const bad = [];
  for (const m of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) bad.push(`index.html: ${m[1]}`);
  for (const m of manifest.matchAll(/"(?:src|start_url|scope)":\s*"(\/[^"]*)"/g)) bad.push(`manifest: ${m[1]}`);
  for (const m of sw.matchAll(/'(\/[^'/][^']*)'/g)) bad.push(`sw.js: ${m[1]}`);
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/from\s+'(\/[^']*)'/g)) bad.push(`${file}: ${m[1]}`);
  }
  assert.deepEqual(bad, []);
});

test('el precache del SW cubre todos los archivos JS, CSS e iconos', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const listed = new Set([...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]));
  const expected = [
    ...jsFiles.map((f) => f.replace(root, '')),
    ...['styles/tokens.css', 'styles/layout.css', 'styles/components.css', 'assets/icons.svg', 'index.html', 'manifest.json'],
    ...readdirSync(join(root, 'assets/icons')).map((f) => `assets/icons/${f}`),
  ];
  assert.deepEqual(expected.filter((f) => !listed.has(f)), []);
});

test('no hay emojis en HTML, JS ni sprite', () => {
  const emoji = /\p{Extended_Pictographic}/u;
  const offenders = [];
  if (emoji.test(html)) offenders.push('index.html');
  if (emoji.test(sprite)) offenders.push('assets/icons.svg');
  for (const { file, text } of sources) if (emoji.test(text)) offenders.push(file);
  assert.deepEqual(offenders, []);
});

// ---------- Sincronización y CSP ----------

const cspMeta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);

test('CSP: meta presente, restrictiva y con la API de GitHub como único origen externo', () => {
  assert.ok(cspMeta, 'falta <meta http-equiv="Content-Security-Policy">');
  const directives = Object.fromEntries(cspMeta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['connect-src'], ["'self'", 'https://api.github.com']);
  assert.deepEqual(directives['img-src'], ["'self'", 'data:']);
  assert.deepEqual(directives['style-src'], ["'self'"]);
  assert.deepEqual(directives['script-src'], ["'self'"]);
  assert.equal(cspMeta[1].includes('unsafe'), false);
  assert.equal(/https?:\/\/(?!api\.github\.com)/.test(cspMeta[1]), false);
});

test('compatible con la CSP: sin <script> ni <style> en línea, sin style="" ni manejadores on*', () => {
  const sprite = readFileSync(join(root, 'assets/icons.svg'), 'utf8');
  const manifest = readFileSync(join(root, 'manifest.json'), 'utf8');
  for (const [name, raw] of [['index.html', html], ['assets/icons.svg', sprite]]) {
    const text = raw.replace(/<!--[\s\S]*?-->/g, '');
    assert.equal(/\sstyle\s*=/.test(text), false, `${name}: atributo style`);
    assert.equal(/<style[\s>]/i.test(text), false, `${name}: <style>`);
    assert.equal(/\son[a-z]+\s*=/i.test(text), false, `${name}: manejador inline`);
  }
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 2);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /\ssrc="\.\//, 'script externo con ruta relativa');
    assert.equal(body.trim(), '', 'script sin contenido en línea');
  }
  assert.equal(/javascript:/i.test(html + manifest), false);
  const jsSources = sources.map((s) => s.text).join('\n');
  assert.equal(/\beval\(|new Function\(|\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(jsSources), false);
  assert.equal(/setAttribute\(\s*['"]style['"]|\.cssText|\.style\.[a-zA-Z]+\s*=/.test(jsSources), false, 'JS sin estilos inline');
});

test('el token nunca se escribe en IndexedDB, backup ni se registra: solo en la clave propia de localStorage', () => {
  const offenders = [];
  for (const { file, text } of sources) {
    if (/console\.\w+\([^)]*token/i.test(text)) offenders.push(`${file}: console con token`);
    if (!file.endsWith('sync/engine.js') && /KEYS\.token|sync\.token/.test(text)) offenders.push(`${file}: accede a la clave del token`);
    if (/tokens?/i.test(text) && /db\/|lib\/backup/.test(file)) offenders.push(`${file}: menciona token`);
  }
  assert.deepEqual(offenders, []);
});

test('sección y sheet de sincronización: ids, estados, atributos del token y iconos', () => {
  for (const id of ['sync-section', 'sync-status', 'sync-last', 'btn-sync-open', 'sheet-sync', 'sync-owner', 'sync-repo', 'sync-token', 'btn-sync-connect', 'btn-sync-now', 'btn-sync-disconnect', 'sync-message', 'form-sync']) {
    assert.ok(idsInHtml.has(id), `falta #${id}`);
  }
  assert.match(html, /<input id="sync-token" type="password" autocomplete="off"/);
  assert.match(html, /<html[^>]*data-sync="off"/);
  assert.match(html, /<time id="sync-last" data-numeric/);
  assert.match(html, /<p id="sync-message" aria-live="polite" data-state="info"/);
  assert.match(html, /<p id="sync-status"[^>]*data-state="off"/);
  assert.match(html, /<section id="sheet-sync"[^>]*data-connection="off"[^>]*hidden/);
  for (const icon of ['sync', 'cloud', 'cloud-off', 'key', 'link']) assert.ok(iconsInSprite.has(icon), `falta icon-${icon}`);
});

test('cada estado de sync del JS existe en la lista oficial y hay una etiqueta por estado', async () => {
  const { SYNC_STATES } = await import('../js/lib/syncstate.js');
  assert.deepEqual(SYNC_STATES, ['off', 'idle', 'syncing', 'pending', 'offline', 'error']);
  const view = sources.find((s) => s.file.endsWith('views/sync.js')).text;
  for (const state of SYNC_STATES) assert.ok(new RegExp(`\\b${state}:`).test(view), `etiqueta/icono para «${state}»`);
});

test('Date.now() solo existe en el reloj', () => {
  const offenders = sources.filter((s) => /Date\.now\(/.test(s.text) && !s.file.endsWith('lib/clock.js')).map((s) => s.file);
  assert.deepEqual(offenders, []);
});
