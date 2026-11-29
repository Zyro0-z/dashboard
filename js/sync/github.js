// Cliente mínimo de la API de contenidos de GitHub (un único archivo: data.json).
// `fetch` se inyecta para poder probarlo. El token solo se usa en la cabecera Authorization:
// nunca se registra, ni va en URLs, mensajes de commit ni errores.

import { decodeUtf8Base64, encodeUtf8Base64 } from '../lib/base64.js';
import { syncError } from './errors.js';

export const API_ROOT = 'https://api.github.com';
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
export const DATA_PATH = 'data.json';

/** @returns {string|null} mensaje de error o null si es válido */
export function validateTarget(owner, repo) {
  if (!OWNER_RE.test(owner ?? '')) return 'El propietario no es válido (letras, números y guiones).';
  if (!REPO_RE.test(repo ?? '') || repo === '.' || repo === '..') return 'El nombre del repositorio no es válido.';
  return null;
}

export function createGithubClient({ fetch, owner, repo, token }) {
  const base = `${API_ROOT}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers = (extra = {}) => ({
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  });

  async function request(url, init) {
    try {
      return await fetch(url, init);
    } catch {
      throw syncError('offline'); // fallo de red (TypeError del navegador)
    }
  }

  /** Convierte una respuesta no válida en el error adecuado. */
  function fail(res) {
    if (res.status === 401) return syncError('auth');
    if (res.status === 403) {
      const limited = res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after');
      return syncError(limited ? 'rate-limit' : 'forbidden');
    }
    if (res.status === 404) return syncError('not-found');
    if (res.status === 429) return syncError('rate-limit');
    return syncError('http', `(código ${res.status})`);
  }

  return {
    /** GET /repos/{owner}/{repo} → { private: boolean } */
    async getRepo() {
      const res = await request(base, { method: 'GET', cache: 'no-store', headers: headers() });
      if (!res.ok) throw fail(res);
      const json = await res.json();
      return { private: json.private === true };
    },

    /**
     * GET del archivo. `etag` activa la revalidación condicional (If-None-Match; el 304 no consume rate limit).
     * @returns {{status:'not-modified'}|{status:'missing'}|{status:'ok', sha:string, etag:string|null, text:string}}
     */
    async getFile({ etag = null } = {}) {
      const extra = etag ? { 'If-None-Match': etag } : {};
      const res = await request(`${base}/contents/${DATA_PATH}`, { method: 'GET', cache: 'no-store', headers: headers(extra) });
      if (res.status === 304) return { status: 'not-modified' };
      if (res.status === 404) return { status: 'missing' };
      if (!res.ok) throw fail(res);
      const json = await res.json();
      if (Array.isArray(json) || json.type === 'dir') throw syncError('invalid-remote');
      if (json.encoding !== 'base64' || typeof json.content !== 'string') throw syncError('too-large');
      return { status: 'ok', sha: json.sha, etag: res.headers.get('etag'), text: decodeUtf8Base64(json.content) };
    },

    /** PUT del archivo (crea si no se pasa sha). Devuelve el nuevo sha. 409/422 → error 'conflict'. */
    async putFile({ text, sha = null, message }) {
      const body = { message, content: encodeUtf8Base64(text) };
      if (sha) body.sha = sha;
      const res = await request(`${base}/contents/${DATA_PATH}`, {
        method: 'PUT',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (res.status === 409 || res.status === 422) throw syncError('conflict');
      if (!res.ok) throw fail(res);
      const json = await res.json();
      return json.content?.sha ?? null;
    },
  };
}
