// Registro de funciones que abren los sheets de edición (se rellena en main.js tras iniciar los formularios).
// Evita dependencias circulares entre vistas y formularios.

export const openers = {
  /** (event|null, trigger, {date, categoryId}) */
  event: () => {},
  /** (subject|null, trigger) */
  subject: () => {},
  /** (block|null, trigger, {weekday}) */
  block: () => {},
  /** (activity|null, trigger, {weekday}) */
  activity: () => {},
  /** (exception|null, trigger, {date, blockId, activityId, kind}) */
  exception: () => {},
  /** (category|null, trigger) */
  category: () => {},
  /** (trigger, {date, undated}) abre «Nuevo evento»; con `date` lo deja en esa fecha y con `undated` en la bandeja */
  quickAdd: () => {},
  /** (trigger) abre «Añadir rápido» (una línea en lenguaje natural) */
  naturalAdd: () => {},
  /** (trigger) abre «Añadir festivos» */
  holidays: () => {},
  /** (file: File, trigger) abre la vista previa de importación de un .ics */
  icsImport: () => {},
};
