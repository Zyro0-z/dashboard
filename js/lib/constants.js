// Constantes de dominio compartidas (lógica pura, sin DOM).

/**
 * Formato del backup JSON. 1 y 2 = formato legado (hitos con tipo fijo); 3 = categorías, eventos y actividades;
 * 4 = eventos recurrentes y de varios días, plantillas, periodos de examen, asistencia y archivo.
 */
export const SCHEMA_VERSION = 4;
export const LEGACY_BACKUP_VERSIONS = [1, 2, 3];
export const APP_ID = 'dashboard-personal';

export const THEMES = ['obsidian', 'paper', 'slate-glass', 'sand', 'nordic-moss'];
export const THEME_MODES = ['auto', ...THEMES];
export const THEME_LABELS = {
  auto: 'Auto',
  obsidian: 'Obsidian',
  paper: 'Paper',
  'slate-glass': 'Slate Glass',
  sand: 'Sand',
  'nordic-moss': 'Nordic Moss',
};

export const TERMS = ['Q1', 'Q2'];
export const TERM_LABELS = { Q1: 'Cuatrimestre 1', Q2: 'Cuatrimestre 2' };

export const CLASS_TYPES = ['theory', 'practice', 'lab'];
export const CLASS_TYPE_LABELS = { theory: 'Teoría', practice: 'Prácticas', lab: 'Laboratorio' };

/** Tipos fijos del esquema anterior; solo se usan al migrar datos y backups antiguos. */
export const LEGACY_TYPE_TO_CATEGORY = {
  exam: 'cat-exam',
  delivery: 'cat-delivery',
  work: 'cat-work',
  defense: 'cat-defense',
};

/** Iconos de categoría (símbolos `icon-cat-*` del sprite). */
export const CATEGORY_ICONS = [
  'cat-examen', 'cat-entrega', 'cat-trabajo', 'cat-defensa', 'cat-coche', 'cat-medico',
  'cat-salud', 'cat-maletin', 'cat-casa', 'cat-compra', 'cat-viaje', 'cat-libro',
  'cat-estrella', 'cat-bandera', 'cat-personas', 'cat-telefono', 'cat-musica', 'cat-codigo',
  'cat-cafe', 'cat-calendario', 'cat-dinero', 'cat-llave', 'cat-corazon', 'cat-otro',
];
export const CATEGORY_ICON_LABELS = {
  'cat-examen': 'Examen', 'cat-entrega': 'Entrega', 'cat-trabajo': 'Trabajo', 'cat-defensa': 'Defensa',
  'cat-coche': 'Coche', 'cat-medico': 'Médico', 'cat-salud': 'Salud', 'cat-maletin': 'Maletín',
  'cat-casa': 'Casa', 'cat-compra': 'Compra', 'cat-viaje': 'Viaje', 'cat-libro': 'Libro',
  'cat-estrella': 'Estrella', 'cat-bandera': 'Bandera', 'cat-personas': 'Personas', 'cat-telefono': 'Teléfono',
  'cat-musica': 'Música', 'cat-codigo': 'Código', 'cat-cafe': 'Café', 'cat-calendario': 'Calendario',
  'cat-dinero': 'Dinero', 'cat-llave': 'Llave', 'cat-corazon': 'Corazón', 'cat-otro': 'Otro',
};
export const CATEGORY_COLORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const EMPHASES = ['high', 'normal'];
export const EMPHASIS_LABELS = { high: 'Alta', normal: 'Normal' };

/**
 * Categorías por defecto (migración y «Vaciar datos»). Los ids son FIJOS: dos dispositivos que migran
 * por separado generan los mismos registros y la fusión no duplica nada.
 */
export const DEFAULT_CATEGORIES = [
  { id: 'cat-exam', name: 'Examen', icon: 'cat-examen', color: 1, emphasis: 'high', graded: true, order: 1 },
  { id: 'cat-delivery', name: 'Entrega', icon: 'cat-entrega', color: 2, emphasis: 'normal', graded: true, order: 2 },
  { id: 'cat-work', name: 'Trabajo', icon: 'cat-trabajo', color: 3, emphasis: 'normal', graded: true, order: 3 },
  { id: 'cat-defense', name: 'Defensa', icon: 'cat-defensa', color: 4, emphasis: 'high', graded: true, order: 4 },
  { id: 'cat-medical', name: 'Cita médica', icon: 'cat-medico', color: 5, emphasis: 'normal', graded: false, order: 5 },
  { id: 'cat-driving', name: 'Prácticas de coche', icon: 'cat-coche', color: 6, emphasis: 'normal', graded: false, order: 6 },
  { id: 'cat-personal', name: 'Personal', icon: 'cat-estrella', color: 7, emphasis: 'normal', graded: false, order: 7 },
  { id: 'cat-other', name: 'Otro', icon: 'cat-otro', color: 8, emphasis: 'normal', graded: false, order: 8 },
];
/** Categoría que se muestra cuando un evento apunta a una que ya no existe. */
export const FALLBACK_CATEGORY = { id: '', name: 'Sin categoría', icon: 'cat-otro', color: 8, emphasis: 'normal', graded: false, order: 999 };

export const STATUSES = ['pending', 'progress', 'done'];
export const STATUS_LABELS = { pending: 'Pendiente', progress: 'En curso', done: 'Hecho' };

/** `done` solo existe para ocurrencias de eventos recurrentes (hecha esa vez). */
export const EXCEPTION_KINDS = ['cancel', 'move', 'holiday', 'done'];
export const EXCEPTION_LABELS = { cancel: 'Cancelada', move: 'Cambiada', holiday: 'Festivo', done: 'Hecha' };

/** Repetición de un evento (semanal, mensual o anual; cada N). */
export const REPEAT_FREQS = ['weekly', 'monthly', 'yearly'];
export const REPEAT_LABELS = { weekly: 'Semanal', monthly: 'Mensual', yearly: 'Anual' };
export const REPEAT_MAX_EVERY = 99;
/** Días máximos que puede durar un evento de varios días. */
export const MAX_SPAN_DAYS = 366;

export const SUBJECT_COLORS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Nota mínima para aprobar. */
export const PASS_GRADE = 5;
/** Objetivos configurables por defecto (además del 5 fijo). */
export const DEFAULT_TARGETS = [7, 9];

/** Avisos previos (minutos) de los .ics exportados; 0 = sin aviso. */
/** Minutos de antelación de la alarma de los .ics exportados; -1 = sin alarma. */
export const ALARM_OFF = -1;
export const ALARM_OPTIONS = [ALARM_OFF, 0, 15, 60, 1440, 2880];
export const DEFAULT_ALARM_MIN = 1440;
/** Días sin exportar una copia antes de avisar (0 = nunca avisar). */
export const BACKUP_DAYS_OPTIONS = [0, 7, 14, 30, 60, 90];
export const DEFAULT_BACKUP_DAYS = 30;

export const DEFAULT_PREFS = {
  theme: 'obsidian',
  activeTerm: 'Q1',
  gymUrl: '',
  targets: DEFAULT_TARGETS,
  alarmMin: DEFAULT_ALARM_MIN,
  backupDays: DEFAULT_BACKUP_DAYS,
};

/** Duración asumida de una sesión de gimnasio (min), solo para el timeline. */
export const GYM_DURATION_MIN = 60;

/** Versión del documento remoto data.json (coincide con el esquema de IndexedDB). */
export const SYNC_SCHEMA_VERSION = 4;
export const SYNC_APP_ID = 'dashboard-personal-sync';
/** Días que se conserva un tombstone antes de purgarlo. */
export const TOMBSTONE_RETENTION_DAYS = 90;

/** Límites del archivo de cuatrimestres. */
export const ARCHIVE_DIR = 'archive';
export const ARCHIVE_MAX_BYTES = 900_000;

// Importación de .ics (CC-038)
export const ICS_MAX_BYTES = 1_000_000;
export const ICS_MAX_EVENTS = 2000;
/** Ocurrencias que se expanden como eventos sueltos cuando la regla no cabe en «repetir» (diaria, varios días a la semana…). */
export const ICS_MAX_EXPANDED = 100;
