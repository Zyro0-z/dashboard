// El Service Worker no debe interceptar ni cachear nada que no sea de su origen (p. ej. api.github.com).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadWorker() {
  const listeners = {};
  const cachePuts = [];
  const self = {
    registration: { scope: 'https://usuario.github.io/dashboard/' },
    location: { origin: 'https://usuario.github.io' },
    addEventListener: (type, fn) => (listeners[type] = fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
  };
  const caches = {
    open: async () => ({ match: async () => undefined, put: async (...a) => cachePuts.push(a) }),
    keys: async () => [],
    delete: async () => true,
  };
  const fetched = [];
  const context = vm.createContext({
    self, caches, URL, Request: class { constructor(url, init) { this.url = url; Object.assign(this, init); } },
    Response: class { constructor(body, init) { this.body = body; Object.assign(this, init); } },
    fetch: async (req) => (fetched.push(req), { ok: true, clone() { return this; }, headers: { get: () => null } }),
  });
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), context);
  return { listeners, cachePuts, fetched };
}

function fetchEvent(url, { method = 'GET', mode = 'cors' } = {}) {
  const event = { request: { url, method, mode }, responded: false, waitUntil() {} };
  event.respondWith = () => (event.responded = true);
  return event;
}

test('las peticiones a api.github.com no se interceptan ni se cachean', () => {
  const sw = loadWorker();
  for (const method of ['GET', 'PUT']) {
    const event = fetchEvent('https://api.github.com/repos/usuario/dashboard-data/contents/data.json', { method });
    sw.listeners.fetch(event);
    assert.equal(event.responded, false, `${method} a api.github.com`);
  }
  assert.equal(sw.cachePuts.length, 0);
  assert.equal(sw.fetched.length, 0);
});

test('cualquier origen externo queda fuera; el propio origen sí se atiende', () => {
  const sw = loadWorker();
  const external = fetchEvent('https://otra-app.example/gym');
  sw.listeners.fetch(external);
  assert.equal(external.responded, false);

  const own = fetchEvent('https://usuario.github.io/dashboard/js/main.js');
  sw.listeners.fetch(own);
  assert.equal(own.responded, true);

  const post = fetchEvent('https://usuario.github.io/dashboard/js/main.js', { method: 'POST' });
  sw.listeners.fetch(post);
  assert.equal(post.responded, false);
});
