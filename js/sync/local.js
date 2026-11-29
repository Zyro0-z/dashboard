// Adaptador de los datos locales (IndexedDB + preferencia gymUrl) para el motor de sincronización.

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

    /** Tras una sincronización correcta ya no hace falta la copia previa a la migración. */
    async afterSync() {
      if (await repo.readPreMigrationBackup()) await repo.clearPreMigrationBackup();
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
