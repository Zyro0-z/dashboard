// Constantes de dominio compartidas (lógica pura, sin DOM).

export const SCHEMA_VERSION = 1;
export const APP_ID = 'dashboard-personal';

export const THEMES = ['obsidian', 'paper', 'slate-glass', 'sand', 'nordic-moss'];
export const THEME_LABELS = {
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

export const MILESTONE_TYPES = ['exam', 'delivery', 'work', 'defense'];
export const MILESTONE_TYPE_LABELS = {
  exam: 'Examen',
  delivery: 'Entrega',
  work: 'Trabajo',
  defense: 'Defensa',
};

export const STATUSES = ['pending', 'progress', 'done'];
export const STATUS_LABELS = { pending: 'Pendiente', progress: 'En progreso', done: 'Entregado' };

export const EXCEPTION_KINDS = ['cancel', 'move', 'holiday'];
export const EXCEPTION_LABELS = { cancel: 'Clase cancelada', move: 'Clase cambiada', holiday: 'Festivo' };

export const SUBJECT_COLORS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Nota mínima para aprobar. */
export const PASS_GRADE = 5;
/** Objetivos configurables por defecto (además del 5 fijo). */
export const DEFAULT_TARGETS = [7, 9];

export const DEFAULT_PREFS = {
  theme: 'obsidian',
  activeTerm: 'Q1',
  gymUrl: '',
  targets: DEFAULT_TARGETS,
};

/** Duración asumida de una sesión de gimnasio (min), solo para el timeline. */
export const GYM_DURATION_MIN = 60;

/** Versión del documento remoto data.json (coincide con el esquema v2 de IndexedDB). */
export const SYNC_SCHEMA_VERSION = 2;
export const SYNC_APP_ID = 'dashboard-personal-sync';
/** Días que se conserva un tombstone antes de purgarlo. */
export const TOMBSTONE_RETENTION_DAYS = 90;
