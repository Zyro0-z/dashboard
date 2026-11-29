import test from 'node:test';
import assert from 'node:assert/strict';
import { SHORTCUTS, TAB_KEYS, isTypingTarget, resolveShortcut } from '../js/lib/shortcuts.js';

const key = (k, extra = {}) => ({ key: k, ...extra });

test('isTypingTarget: campos de texto sí; botones, casillas e interruptores no', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isTypingTarget({ tagName: 'input', type: 'search' }), true);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'date' }), true);
  assert.equal(isTypingTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTypingTarget({ tagName: 'BODY' }), false);
  assert.equal(isTypingTarget(null), false);
});

test('resolveShortcut: letras, números y barra', () => {
  assert.deepEqual(resolveShortcut(key('n')), { type: 'new' });
  assert.deepEqual(resolveShortcut(key('/')), { type: 'search' });
  assert.deepEqual(resolveShortcut(key('t')), { type: 'today' });
  assert.deepEqual(resolveShortcut(key('?')), { type: 'help' });
  assert.deepEqual(resolveShortcut(key('Escape')), { type: 'escape' });
  for (const [number, tab] of Object.entries(TAB_KEYS)) assert.deepEqual(resolveShortcut(key(number)), { type: 'tab', value: tab });
  assert.equal(resolveShortcut(key('5')), null);
  assert.equal(resolveShortcut(key('x')), null);
});

test('resolveShortcut: no actúa al escribir, con modificadores ni con un sheet abierto (salvo la ayuda)', () => {
  assert.equal(resolveShortcut(key('n'), { typing: true }), null);
  assert.equal(resolveShortcut(key('?'), { typing: true }), null);
  assert.equal(resolveShortcut(key('n', { ctrlKey: true })), null);
  assert.equal(resolveShortcut(key('n', { metaKey: true })), null);
  assert.equal(resolveShortcut(key('t', { altKey: true })), null);
  assert.equal(resolveShortcut(key('n'), { sheetOpen: true }), null);
  assert.equal(resolveShortcut(key('1'), { sheetOpen: true }), null);
  assert.deepEqual(resolveShortcut(key('?'), { sheetOpen: true }), { type: 'help' });
});

test('resolveShortcut: las flechas y el cambio de vista solo existen en Calendario', () => {
  assert.equal(resolveShortcut(key('ArrowLeft'), { view: 'today' }), null);
  assert.deepEqual(resolveShortcut(key('ArrowLeft'), { view: 'calendar' }), { type: 'day', value: -1 });
  assert.deepEqual(resolveShortcut(key('ArrowRight'), { view: 'calendar' }), { type: 'day', value: 1 });
  assert.deepEqual(resolveShortcut(key('ArrowUp'), { view: 'calendar' }), { type: 'day', value: -7 });
  assert.deepEqual(resolveShortcut(key('ArrowDown'), { view: 'calendar' }), { type: 'day', value: 7 });
  assert.equal(resolveShortcut(key('ArrowDown'), { view: 'calendar', idle: false }), null, 'con el foco en un control no se roban las flechas');
  assert.deepEqual(resolveShortcut(key('PageUp'), { view: 'calendar' }), { type: 'period', value: -1 });
  assert.deepEqual(resolveShortcut(key('PageDown'), { view: 'calendar' }), { type: 'period', value: 1 });
  assert.deepEqual(resolveShortcut(key('w'), { view: 'calendar' }), { type: 'calview', value: 'week' });
  assert.deepEqual(resolveShortcut(key('m'), { view: 'calendar' }), { type: 'calview', value: 'month' });
  assert.equal(resolveShortcut(key('w'), { view: 'radar' }), null);
});

test('la lista oficial tiene etiquetas cortas, sin emojis y grupos válidos', () => {
  const groups = new Set(['general', 'navegacion', 'calendario']);
  for (const shortcut of SHORTCUTS) {
    assert.ok(groups.has(shortcut.group));
    assert.ok(shortcut.keys.length > 0 && shortcut.label.length <= 16, shortcut.label);
    assert.equal(/\p{Extended_Pictographic}/u.test(shortcut.label + shortcut.keys.join('')), false);
  }
});
