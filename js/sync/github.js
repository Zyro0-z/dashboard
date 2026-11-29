// Cliente mínimo de la API de contenidos de GitHub (un único archivo: data.json).
// `fetch` se inyecta para poder probarlo. El token solo se usa en la cabecera Authorization:
// nunca se registra, ni va en URLs, mensajes de commit ni errores.

import { decodeUtf8Base64, encodeUtf8Base64 } from '../lib/base64.js';
import { syncError } from './errors.js';

export const API_ROOT = 'https://api.github.com';
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
export const DATA_PATH = 'data.json';
const PATH_RE = /^(?:data\.json|archive\/[A-Za-z0-9_-]{1,64}\.json)$/;
/** Solo se leen y escriben `data.json` y `archive/<id>.json`: nada que venga de fuera puede apuntar a otra ruta. */
const safePath = (path) => {
  if (!PATH_RE.test(path)) throw syncError('invalid-remote', '(ruta no permitida)');
  return path;
};
export const REQUEST_TIMEOUT_MS = 20_000;

/** @returns {string|null} mensaje de error o null si es válido */
export function validateTarget(owner, repo) {
  if (!OWNER_RE.test(owner ?? '')) return 'El propietario no es válido (letras, números y guiones).';
  if (!REPO_RE.test(repo ?? '') || repo === '.' || repo === '..') return 'El nombre del repositorio no es válido.';
  return null;
}

export function createGithubClient({ fetch, owner, repo, token, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const base = `${API_ROOT}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers = (extra = {}) => ({
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  });

  /**
   * fetch con límite de tiempo (cubre también la lectura del cuerpo). Un fallo de red o un aborto por tiempo es
   * `offline`: el siguiente ciclo lo resuelve con GET + merge (idempotente), también si un PUT quedó a medias.
   * @returns {{res: Response, body: any}} body = JSON del cuerpo (null si no hay o no es JSON)
   */
  async function request(url, init) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, controller ? { ...init, signal: controller.signal } : init);
      let body = null;
      if (res.status !== 304 && typeof res.json === 'function') {
        try {
          body = await res.json();
        } catch {
          body = null;
        }
      }
      if (controller?.signal.aborted) throw new Error('timeout');
      return { res, body };
    } catch {
      throw syncError('offline'); // fallo de red (TypeError del navegador) o tiempo agotado
    } finally {
      clearTimeout(timer);
    }
  }

  /** Convierte una respuesta no válida en el error adecuado. */
  function fail(res) {
    if (res.status === 401) return syncError('auth');
    if (res.status === 403 || res.status === 429) {
      const limited = res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after');
      if (!limited) return syncError('forbidden');
      const error = syncError('rate-limit');
      const seconds = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      if (Number.isFinite(seconds) && seconds >= 0) error.retryAfter = seconds;
      return error;
    }
    if (res.status === 404) return syncError('not-found');
    return syncError('http', `(código ${res.status})`);
  }

  const serverDate = (res) => {
    const ms = Date.parse(res.headers.get('date') ?? '');
    return Number.isFinite(ms) ? ms : null;
  };

  return {
    /** GET /repos/{owner}/{repo} → { private: boolean } */
    async getRepo() {
      const { res, body } = await request(base, { method: 'GET', cache: 'no-store', headers: headers() });
      if (!res.ok) throw fail(res);
      return { private: body?.private === true };
    },

    /**
     * GET del archivo. `etag` activa la revalidación condicional (If-None-Match; el 304 no consume rate limit).
     * Todas las respuestas llevan `serverDate` (ms, cabecera Date de GitHub o null): reloj de referencia del servidor.
     * @returns {{status:'not-modified'}|{status:'missing'}|{status:'ok', sha:string, etag:string|null, text:string}}
     */
    async getFile({ etag = null, path = DATA_PATH } = {}) {
      const extra = etag ? { 'If-None-Match': etag } : {};
      const { res, body: json } = await request(`${base}/contents/${safePath(path)}`, { method: 'GET', cache: 'no-store', headers: headers(extra) });
      const date = serverDate(res);
      if (res.status === 304) return { status: 'not-modified', serverDate: date };
      if (res.status === 404) return { status: 'missing', serverDate: date };
      if (!res.ok) throw fail(res);
      if (!json || typeof json !== 'object') throw syncError('http', '(respuesta ilegible)');
      if (Array.isArray(json) || json.type === 'dir') throw syncError('invalid-remote');
      if (json.encoding !== 'base64' || typeof json.content !== 'string') throw syncError('too-large');
      return { status: 'ok', sha: json.sha, etag: res.headers.get('etag'), text: decodeUtf8Base64(json.content), serverDate: date };
    },

    /**
     * PUT del archivo (crea si no se pasa sha). Devuelve el nuevo sha.
     * 409 → 'conflict'. 422 → 'conflict' SOLO si el mensaje habla del sha; «too large» → 'too-large'; el resto es un
     * error http con el motivo (reintentar no lo arregla).
     */
    async putFile({ text, sha = null, message, path = DATA_PATH }) {
      const payload = { message, content: encodeUtf8Base64(text) };
      if (sha) payload.sha = sha;
      const { res, body } = await request(`${base}/contents/${safePath(path)}`, {
        method: 'PUT',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (res.status === 409) throw syncError('conflict');
      if (res.status === 422) {
        const reason = String(body?.message ?? '');
        if (/\bsha\b/i.test(reason)) throw syncError('conflict');
        if (/too (large|big)|exceeds/i.test(reason)) throw syncError('too-large');
        throw syncError('http', `(código 422${reason ? `: ${reason.slice(0, 80)}` : ''})`);
      }
      if (!res.ok) throw fail(res);
      return body?.content?.sha ?? null;
    },
  };
}
