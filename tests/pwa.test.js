// CC-027 (manifiesto) y CC-028 (imágenes de arranque de iOS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
const pngSize = (path) => {
  const bytes = readFileSync(new URL(path, root));
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG', path);
  return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
};

test('CC-027: el manifiesto tiene id, rutas relativas y el mismo color que la meta theme-color', () => {
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  const meta = html.match(/<meta name="theme-color" content="(#[0-9a-f]{6})"(?: id="meta-theme-color")?>/i)?.[1];
  assert.ok(meta);
  assert.equal(manifest.theme_color.toLowerCase(), meta.toLowerCase());
  assert.equal(manifest.background_color.toLowerCase(), meta.toLowerCase());
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), icon.src);
});

test('CC-028: cada apple-touch-startup-image existe, mide exactamente lo que dice su media y es relativa', () => {
  const links = [...html.matchAll(/<link rel="apple-touch-startup-image" href="([^"]+)" media="([^"]+)">/g)];
  assert.ok(links.length >= 8, 'iPhone actuales cubiertos');
  const seen = new Set();
  for (const [, href, media] of links) {
    assert.match(href, /^\.\/assets\/splash\/[\w.-]+\.png$/);
    const [, w, h, ratio] = media.match(/device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: portrait\)/) ?? [];
    assert.ok(w, media);
    assert.deepEqual(pngSize(href.slice(2)), { w: w * ratio, h: h * ratio }, href);
    assert.equal(seen.has(media), false, `media duplicada ${media}`);
    seen.add(media);
  }
});

test('CC-028: las imágenes de arranque NO van al precache (iOS las pide por su cuenta; pesarían en la instalación)', () => {
  assert.doesNotMatch(readFileSync(new URL('sw.js', root), 'utf8'), /assets\/splash/);
});
