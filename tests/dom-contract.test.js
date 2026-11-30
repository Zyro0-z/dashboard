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
    for (const m of text.matchAll(/'(type-(?:theory|practice|lab)|status-(?:pending|progress|done)|tab-[a-z]+|gym|rest|holiday|cancelled|moved|check|cat-(?:examen|entrega|trabajo|defensa|coche|medico|salud|maletin|casa|compra|viaje|libro|estrella|bandera|personas|telefono|musica|codigo|cafe|calendario|dinero|llave|corazon|otro))'/g)) {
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
    ...['styles/tokens.css', 'styles/layout.css', 'styles/components.css', 'styles/debug.css', 'assets/icons.svg', 'index.html', 'manifest.json'],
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
  assert.match(html, /<time id="sync-last"[^>]*data-numeric/);
  assert.match(html, /<p id="sync-message" aria-live="polite" data-state="info"/);
  assert.match(html, /<p id="sync-status"[^>]*data-state="off"/);
  assert.match(html, /<section id="sheet-sync"[^>]*data-connection="off"[^>]*hidden/);
  for (const icon of ['sync', 'cloud', 'cloud-off', 'key', 'link']) assert.ok(iconsInSprite.has(icon), `falta icon-${icon}`);
});

test('cada estado de sync del JS existe en la lista oficial y hay una etiqueta por estado', async () => {
  const { SYNC_STATES } = await import('../js/lib/syncstate.js');
  assert.deepEqual(SYNC_STATES, ['off', 'idle', 'syncing', 'pending', 'offline', 'error', 'conflict']);
  const view = sources.find((s) => s.file.endsWith('views/sync.js')).text;
  for (const state of SYNC_STATES) assert.ok(new RegExp(`\\b${state}:`).test(view), `etiqueta/icono para «${state}»`);
});

test('Date.now() solo existe en el reloj', () => {
  const offenders = sources.filter((s) => /Date\.now\(/.test(s.text) && !s.file.endsWith('lib/clock.js')).map((s) => s.file);
  assert.deepEqual(offenders, []);
});

// ---------- Ronda 3: shell, ajustes por subpáginas, sheets, categorías ----------

const templateOf = (id) => html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)</template>`))?.[1] ?? '';
const sheetOf = (id) => html.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0] ?? '';

test('viewport y PWA: meta exactos', () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
});

test('shell: #shell contiene #app-scroll (con <main id="app">) y #tabbar como hermanos; el FAB está dentro', () => {
  const shell = html.match(/<div id="shell">([\s\S]*?)\n<\/div>\n\n<!-- =+ SHEETS/)?.[1];
  assert.ok(shell, 'no se encuentra #shell');
  assert.match(shell, /<div id="app-scroll" data-role="scroll">\s*(?:<!--[^>]*-->\s*<div id="pull-sync"[\s\S]*?<\/div>\s*)?<main id="app"/);
  assert.match(shell, /<\/main>\s*<\/div>\s*\n\s*<!--[^>]*-->\s*<nav id="tabbar"/);
  assert.match(shell, /<button type="button" id="fab-add"/);
  assert.equal(/id="app-shell"/.test(html), false, 'el id antiguo no debe existir');
  assert.ok(html.indexOf('id="scrim"') > html.indexOf('id="fab-add"'));
});

test('Ajustes: subvistas, páginas y botón de volver', () => {
  const pages = [...html.matchAll(/data-role="settings-page" data-page="([^"]+)"( hidden)?/g)];
  assert.deepEqual(pages.map((m) => m[1]), ['home', 'subjects', 'schedule', 'exceptions', 'categories', 'periods', 'templates', 'gym', 'appearance', 'grades', 'sync', 'archive', 'trash', 'data', 'diagnostics']);
  assert.equal(pages[0][2], undefined, 'home visible');
  assert.ok(pages.slice(1).every((m) => m[2]), 'el resto oculto');
  assert.match(html, /<div id="settings" data-subview="home">/);
  assert.match(html, /<button type="button" id="settings-back"[^>]*hidden/);
  assert.ok(idsInHtml.has('settings-title'));
  const targets = [...html.matchAll(/data-role="row" data-target="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(targets.sort(), ['appearance', 'archive', 'categories', 'data', 'diagnostics', 'exceptions', 'grades', 'gym', 'periods', 'schedule', 'subjects', 'sync', 'templates', 'trash']);
  const first = html.match(/<div data-role="settings-page" data-page="home">([\s\S]*?)<!-- Asignaturas -->/)[1];
  assert.ok((first.match(/data-role="group"/g) ?? []).length >= 3);
  for (const m of first.matchAll(/<button[^>]*data-role="row"[\s\S]*?<\/button>/g)) {
    for (const slot of ['icon', 'label', 'value', 'chevron']) assert.ok(m[0].includes(`data-slot="${slot}"`), `fila sin slot ${slot}`);
  }
});

test('JS: las subvistas de settings.js coinciden con las páginas del HTML', () => {
  const settings = sources.find((s) => s.file.endsWith('views/settings.js')).text;
  const listed = settings.match(/export const SUBVIEWS = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  const pages = [...html.matchAll(/data-role="settings-page" data-page="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(listed, pages);
});

test('sheets: cabecera, cuerpo y pie en cada uno; el pie queda fuera del cuerpo con scroll', () => {
  const ids = ['sheet-quickadd', 'sheet-event', 'sheet-subject', 'sheet-block', 'sheet-activity', 'sheet-exception', 'sheet-category', 'sheet-reassign', 'sheet-confirm', 'sheet-sync', 'sheet-ics', 'sheet-holidays', 'sheet-period', 'sheet-archive', 'sheet-search', 'sheet-shortcuts', 'sheet-onboarding'];
  for (const id of ids) {
    const sheet = sheetOf(id);
    assert.ok(sheet, `falta #${id}`);
    const header = sheet.indexOf('data-role="sheet-header"');
    const body = sheet.indexOf('data-role="sheet-body"');
    const footer = sheet.indexOf('data-role="sheet-footer"');
    assert.ok(header > -1 && body > header && footer > body, `${id}: orden header < body < footer`);
    assert.equal((sheet.match(/data-role="sheet-body"/g) ?? []).length, 1, `${id}: un solo cuerpo`);
    // El botón de enviar vive en el pie y apunta al formulario con form="…".
    const formId = sheet.match(/<form id="([^"]+)"/)?.[1];
    if (formId) {
      const footerText = sheet.slice(footer);
      assert.match(footerText, new RegExp(`type="submit" form="${formId}"`), `${id}: submit en el pie`);
      assert.ok(sheet.indexOf('</form>') < footer, `${id}: el pie va después del formulario`);
    }
  }
});

test('sheets con «Más»: un único disparador con aria-expanded y su panel oculto', () => {
  for (const id of ['sheet-event', 'sheet-subject']) {
    const sheet = sheetOf(id);
    assert.equal((sheet.match(/data-role="more"/g) ?? []).length, 1);
    assert.match(sheet, /data-role="more" aria-expanded="false"/);
    assert.match(sheet, /data-role="more-panel" hidden/);
  }
});

test('controles semánticos: segmentados con radiogroup y radios, interruptores con role="switch" y aria-checked', () => {
  assert.ok((html.match(/role="radiogroup"/g) ?? []).length >= 6);
  for (const m of html.matchAll(/<button[^>]*role="radio"[^>]*>/g)) assert.match(m[0], /aria-checked="(true|false)"/);
  for (const m of html.matchAll(/<button[^>]*role="switch"[^>]*>/g)) assert.match(m[0], /aria-checked="(true|false)"/);
  assert.ok((html.match(/role="switch"/g) ?? []).length >= 4);
});

test('plantillas de fila y tarjeta con los slots del contrato', () => {
  const need = {
    'tpl-timeline-item': ['accent', 'icon', 'title', 'subtitle', 'meta', 'badge', 'chevron', 'progress', 'time'],
    'tpl-event-row': ['accent', 'icon', 'title', 'subtitle', 'meta', 'badge', 'chevron', 'progress', 'time', 'countdown'],
    'tpl-category-row': ['accent', 'icon', 'title', 'meta', 'badge', 'chevron'],
    'tpl-subject-row': ['title', 'subtitle', 'meta', 'chevron'],
    'tpl-block-row': ['time', 'title', 'meta', 'chevron'],
    'tpl-activity-row': ['icon', 'time', 'title', 'meta', 'chevron'],
    'tpl-exception-row': ['icon', 'time', 'title', 'meta', 'chevron'],
    'tpl-grade-card': ['accent', 'title', 'subtitle', 'progress'],
    'tpl-debug-row': ['label', 'value'],
  };
  for (const [id, slots] of Object.entries(need)) {
    const tpl = templateOf(id);
    assert.ok(tpl, `falta <template id="${id}">`);
    for (const slot of slots) assert.ok(tpl.includes(`data-slot="${slot}"`), `${id}: falta data-slot="${slot}"`);
  }
  assert.ok(!html.includes('tpl-milestone-row') && !html.includes('sheet-milestone'));
});

test('atributos de categoría: data-cat + data-emphasis; marcadores con data-kind; sin data-type de hito', () => {
  assert.match(templateOf('tpl-event-row'), /data-cat="" data-emphasis=""/);
  assert.match(templateOf('tpl-marker'), /data-role="marker" data-kind=""/);
  assert.match(templateOf('tpl-category-row'), /data-cat="" data-emphasis=""/);
  const daylist = sources.find((s) => s.file.endsWith('ui/daylist.js')).text;
  assert.match(daylist, /cat: category\.color, emphasis: category\.emphasis/);
  for (const { file, text } of sources) {
    assert.equal(/MILESTONE|milestone/.test(text) && !/migrate|merge|backup|db\/db|constants/.test(file), false, `${file}: rastro de hitos`);
  }
});

test('pestaña «Próximos» y textos principales', () => {
  assert.match(html, /<span data-role="label">Próximos<\/span>/);
  assert.equal(html.includes('Entregas'), false);
  assert.equal(html.includes('hito'), false);
});

test('Diagnóstico: botón, panel y sondas; debug.css enlazado y con las sondas', () => {
  assert.ok(idsInHtml.has('btn-debug'));
  assert.match(html, /data-role="debug"/);
  for (const probe of ['vh', 'svh', 'lvh', 'dvh', 'safe-top', 'safe-bottom']) assert.match(html, new RegExp(`data-probe="${probe}"`));
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\/debug\.css">/);
  const css = readFileSync(join(root, 'styles/debug.css'), 'utf8');
  for (const probe of ['vh', 'svh', 'lvh', 'dvh']) assert.ok(css.includes(`[data-probe="${probe}"] { height: 100${probe}; }`));
  assert.ok(css.includes('env(safe-area-inset-top)') && css.includes('env(safe-area-inset-bottom)'));
  const diag = sources.find((s) => s.file.endsWith('views/diagnostics.js')).text;
  for (const label of ['innerWidth', 'visualViewport', 'screen', 'navigator.standalone', 'display-mode', '#shell', '#app-scroll', '#tabbar']) assert.ok(diag.includes(label), label);
});

test('categorías: los 24 iconos del conjunto fijo existen en el sprite y hay 12 tokens --cat por tema', async () => {
  const { CATEGORY_ICONS, DEFAULT_CATEGORIES } = await import('../js/lib/constants.js');
  assert.equal(CATEGORY_ICONS.length, 24);
  for (const name of [...CATEGORY_ICONS, 'category', 'activity']) assert.ok(iconsInSprite.has(name), `falta icon-${name}`);
  for (const c of DEFAULT_CATEGORIES) assert.ok(CATEGORY_ICONS.includes(c.icon));
  const tokens = readFileSync(join(root, 'styles/tokens.css'), 'utf8');
  const blocks = tokens.split(/\n(?=:root,|\[data-theme=)/).filter((b) => b.includes('--bg:'));
  assert.equal(blocks.length, 5);
  for (const block of blocks) for (let n = 1; n <= 12; n++) assert.match(block, new RegExp(`--cat-${n}: #[0-9a-f]{6};`));
});

test('V2 wireframe: bloque marcado al final de layout.css y components.css', () => {
  for (const file of ['styles/layout.css', 'styles/components.css']) {
    const css = readFileSync(join(root, file), 'utf8');
    const at = css.indexOf('/* WIREFRAME-V2: a sustituir por agy */');
    assert.ok(at > 0, `${file}: falta el marcador`);
    assert.equal(css.indexOf('/* WIREFRAME-V2', at + 10), -1, `${file}: un único bloque`);
  }
});

test('teclado: el JS fija --vv-height, --vv-offset y data-state="keyboard"', () => {
  const vp = sources.find((s) => s.file.endsWith('ui/viewport.js')).text;
  assert.ok(vp.includes("'--vv-height'") && vp.includes("'--vv-offset'"));
  const sheets = sources.find((s) => s.file.endsWith('ui/sheets.js')).text;
  assert.ok(sheets.includes("'keyboard'"));
});

test('CC-008: boot-guard.js es un script clásico previo a main.js y #boot-error tiene su botón', () => {
  const guard = html.indexOf('src="./js/boot-guard.js"');
  const main = html.indexOf('type="module" src="./js/main.js"');
  assert.ok(guard > 0 && main > guard, 'boot-guard.js debe cargarse antes que main.js');
  assert.doesNotMatch(html.slice(guard - 30, guard + 40), /type="module"/);
  assert.match(html, /<div id="boot-error" role="alert" hidden>[\s\S]*?data-role="reload"/);
  const source = readFileSync(join(root, 'js/boot-guard.js'), 'utf8');
  assert.doesNotMatch(source, /\bimport\b|\bexport\b/, 'debe ser un script clásico');
  assert.match(readFileSync(join(root, 'js/main.js'), 'utf8'), /app:booted/);
});

test('CC-018: el aviso tiene un botón de acción para «Deshacer»', () => {
  assert.match(html, /<div id="toast"[\s\S]*?<button type="button" data-role="action" hidden>/);
});

// Ronda 3 · bloque 12: pantallas de las rondas 1–2 con estructura homogénea (lista + vacío con ilustración y texto; filas con slots).

test('rondas 1–2: cada lista de Ajustes tiene su vacío con ilustración, texto y estado', () => {
  for (const name of ['periods', 'templates', 'archive', 'trash']) {
    assert.ok(idsInHtml.has(`${name}-list`), `${name}-list`);
    const empty = html.match(new RegExp(`<div id="${name}-empty"[^>]*>([\\s\\S]*?)</div>`));
    assert.ok(empty, `${name}-empty`);
    assert.match(empty[0], /data-state="empty"/, `${name}-empty: estado`);
    assert.match(empty[1], /data-slot="illustration"/, `${name}-empty: ilustración`);
    assert.match(empty[1], /data-role="text"/, `${name}-empty: texto`);
  }
});

test('rondas 1–2: las filas de lista tienen raíz, acento y título con slot', () => {
  for (const id of ['tpl-trash-row', 'tpl-template-row', 'tpl-search-row', 'tpl-period-row', 'tpl-archive-row', 'tpl-ics-map']) {
    const tpl = templateOf(id);
    assert.match(tpl, /data-role="root"/, `${id}: raíz`);
    assert.match(tpl, /data-slot="title"/, `${id}: título`);
  }
  for (const id of ['tpl-trash-row', 'tpl-template-row', 'tpl-search-row', 'tpl-period-row', 'tpl-archive-row']) {
    assert.match(templateOf(id), /data-slot="accent"/, `${id}: acento`);
  }
  for (const id of ['tpl-archive-count', 'tpl-ics-count']) {
    const tpl = templateOf(id);
    assert.match(tpl, /data-slot="label"/, `${id}: label`);
    assert.match(tpl, /data-slot="value"/, `${id}: value`);
  }
});

test('rondas 1–2: búsqueda, .ics y festivos son sheets con cabecera, cuerpo y pie, y la búsqueda declara sus estados', () => {
  for (const id of ['sheet-search', 'sheet-ics', 'sheet-holidays', 'sheet-period', 'sheet-archive']) {
    const sheet = html.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0] ?? '';
    assert.match(sheet, /data-role="sheet-header"/, `${id}: cabecera`);
    assert.match(sheet, /data-role="sheet-body"/, `${id}: cuerpo`);
    assert.match(sheet, /data-role="sheet-footer"/, `${id}: pie`);
    assert.match(sheet, /data-slot="grabber"/, `${id}: grabber`);
  }
  assert.match(html, /<section id="sheet-search"[^>]*data-result="idle"/);
  assert.match(html, /data-role="search-empty" data-slot="empty"/);
});

// Ronda 3: DESIGN_CONTRACT.md documenta todo lo nuevo (ids, plantillas, ilustraciones, custom properties, formas y bloques de CSS).
const contract = readFileSync(join(root, 'DESIGN_CONTRACT.md'), 'utf8');

test('ronda 3: el contrato documenta ids, plantillas, ilustraciones, custom properties y formas nuevos', () => {
  const ids = ['kpi-strip', 'gym-week', 'pull-sync', 'sheet-onboarding', 'sheet-shortcuts', 'shortcuts-list', 'cal-view', 'month-view', 'week-view', 'week-days', 'week-hours', 'detail-pane', 'theme-options', 'theme-auto', 'accent-options', 'density-options', 'grades-summary', 'attendance-list', 'meta-theme-color', 'btn-onboarding-create', 'btn-onboarding-seed', 'onboarding-term', 'fab-quick', 'sheet-natural', 'form-natural'];
  for (const id of ids) assert.ok(contract.includes(id), `contrato: #${id}`);
  for (const tpl of ['tpl-shortcut-row', 'tpl-week-hour', 'tpl-week-day', 'tpl-week-block', 'tpl-attendance-card']) assert.ok(contract.includes(tpl), `contrato: ${tpl}`);
  for (const illu of [...sprite.matchAll(/<symbol id="(illu-[^"]+)"/g)].map((m) => m[1])) assert.ok(contract.includes(illu), `contrato: ${illu}`);
  for (const prop of ['--pct', '--pull', '--swipe-x', '--drag-y', '--start', '--span', '--lane', '--lanes', '--grid-minutes']) assert.ok(contract.includes(prop), `contrato: ${prop}`);
  for (const shape of ['circle', 'square', 'triangle', 'diamond', 'plus', 'hexagon']) assert.ok(contract.includes(shape), `contrato: forma ${shape}`);
});

test('ronda 3: los bloques WIREFRAME-V3 de la ronda están numerados y el contrato nombra su ubicación', () => {
  const css = readFileSync(join(root, 'styles/layout.css'), 'utf8');
  const blocks = [...css.matchAll(/WIREFRAME-V3: a sustituir por agy \(ronda 3 · bloque (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(blocks, [1, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.match(contract, /bloques 1, 3 a 11/);
});
