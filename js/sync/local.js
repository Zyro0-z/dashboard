// Adaptador de los datos locales (IndexedDB + preferencia gymUrl) para el motor de sincronización.

import { serializeBody } from '../lib/archive.js';
import { SYNC_APP_ID, SYNC_SCHEMA_VERSION } from '../lib/constants.js';
import { gymUrlStamp } from '../db/prefs.js';
import * as repo from '../db/repo.js';
import * as store from '../state/store.js';

export function createLocalAdapter() {
  return {
    /** Documento completo (tombstones incluidos) + gymUrl con su sello. */
    async readDoc() {
      const raw = await repo.loadAllRaw();
      return {
        app: SYNC_APP_ID,
        schemaVersion: SYNC_SCHEMA_VERSION,
        ...raw,
        prefs: { gymUrl: { value: store.state.prefs.gymUrl, updatedAt: gymUrlStamp() } },
      };
    },

    /** Contenidos de archivo aún sin subir a la nube: [{ id, text }] (solo de archivos vivos). */
    async pendingArchiveUploads() {
      const [bodies, raw] = await Promise.all([repo.listArchiveBodies(), repo.loadAllRaw()]);
      const live = new Set(raw.archives.filter((a) => typeof a.deletedAt !== 'number').map((a) => a.id));
      return bodies.filter((b) => !b.uploaded && live.has(b.id)).map((b) => ({ id: b.id, text: serializeBody(b.body) }));
    },
    markArchiveUploaded: (id) => repo.markArchiveUploaded(id),
    /** Archivos vivos del índice cuyo contenido no está en este dispositivo. */
    async missingArchiveIds() {
      const [bodies, raw] = await Promise.all([repo.listArchiveBodies(), repo.loadAllRaw()]);
      const have = new Set(bodies.map((b) => b.id));
      return raw.archives.filter((a) => typeof a.deletedAt !== 'number' && !have.has(a.id)).map((a) => a.id);
    },
    storeArchiveBody: (id, body) => repo.putArchiveBody({ id, body, uploaded: true }),

    /** Tras una sincronización correcta ya no hace falta la copia previa a la migración. */
    async afterSync() {
      if (await repo.readPreMigrationBackup()) await repo.clearPreMigrationBackup();
      await repo.pruneArchiveBodies();
    },

    /** Aplica el documento fusionado. @returns {Promise<boolean>} true si cambió algo local */
    async applyDoc(doc) {
      let changed = await repo.applyDoc(doc);
      const remoteUrl = doc.prefs?.gymUrl;
      if (remoteUrl && remoteUrl.updatedAt >= gymUrlStamp() && remoteUrl.value !== store.state.prefs.gymUrl) {
        store.applyRemoteGymUrl(remoteUrl.value, remoteUrl.updatedAt);
        changed = true;
      }
      return changed;
    },
  };
}
