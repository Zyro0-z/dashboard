// Errores de sincronización con mensajes legibles en español.

export const SYNC_MESSAGES = {
  'invalid-input': 'Revisa los datos introducidos.',
  auth: 'El token no es válido o ha caducado.',
  forbidden: 'El token no tiene permisos suficientes: necesita «Contents: lectura y escritura» sobre este repositorio.',
  'not-found': 'No se encuentra el repositorio. Revisa el propietario y el nombre, y que el token tenga acceso a él.',
  'public-repo': 'El repositorio es público. Por seguridad solo se admiten repositorios privados.',
  offline: 'Sin conexión. Los cambios se subirán cuando vuelva la red.',
  conflict: 'No se pudo resolver el conflicto tras 3 intentos. Vuelve a intentarlo.',
  'rate-limit': 'GitHub ha limitado las peticiones. Se reintentará más tarde.',
  'invalid-remote': 'El archivo data.json de la nube no tiene un formato válido. No se ha modificado.',
  'update-required': 'Actualiza la app.',
  'too-large': 'El archivo data.json de la nube es demasiado grande para la API de contenidos.',
  http: 'GitHub ha devuelto un error inesperado.',
  cancelled: 'Conexión cancelada.',
};

/** Errores que no se arreglan reintentando solos: la sincronización automática se detiene. */
export const FATAL_CODES = new Set(['invalid-input', 'auth', 'forbidden', 'not-found', 'public-repo', 'invalid-remote', 'too-large', 'update-required']);

export class SyncError extends Error {
  constructor(code, detail) {
    super(detail ? `${SYNC_MESSAGES[code]} ${detail}` : SYNC_MESSAGES[code] ?? SYNC_MESSAGES.http);
    this.name = 'SyncError';
    this.code = code;
    this.fatal = FATAL_CODES.has(code);
    /** Segundos que pidió esperar GitHub (cabecera Retry-After), solo en 'rate-limit'. */
    this.retryAfter = null;
  }
}

export const syncError = (code, detail) => new SyncError(code, detail);
