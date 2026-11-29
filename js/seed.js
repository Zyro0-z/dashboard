// Datos de ejemplo RELATIVOS a la fecha actual (nada de fechas fijas).
// Función pura: recibe now() y devuelve el conjunto de datos; no toca DB ni DOM.
//
// Cobertura:
//  - 8 asignaturas (colores 1–8). Las 4 del cuatrimestre ACTIVO llevan todo el escaparate;
//    las otras 4 (cuatrimestre contrario) llevan casos de nota: pesos excedidos y sin peso restante.
//  - Bloques de los 3 tipos en varios días; si hoy es fin de semana se copia el patrón del lunes
//    a hoy para que la vista Hoy no salga vacía.
//  - Excepciones: cancelada y cambiada HOY, cancelada/cambiada mañana o pasado, festivos futuro y pasado.
//  - Gym con sesiones, un día de descanso (miércoles) y días completados.
//  - Eventos con nota (categorías Examen/Entrega/Trabajo/Defensa × 3 estados): uno hoy, uno en <48 h, uno pasado,
//    con/sin hora, con/sin nota, con checklist.
//  - Eventos sin asignatura (cita médica, prácticas de coche, personal) y dos actividades recurrentes.
//  - Notas: una aprobada (CAL), una con objetivo inalcanzable (POO), una con pesos incompletos (FIS).

import { defaultCategories } from './lib/categories.js';
import { CLASS_TYPES } from './lib/constants.js';
import { addDays, isoWeekday } from './lib/dates.js';

const SLOTS = [
  ['08:30', '10:30'],
  ['11:00', '13:00'],
  ['15:30', '17:30'],
  ['17:45', '19:15'],
];

const ROOM_PREFIX = { theory: 'Aula 1.0', practice: 'Aula 2.0', lab: 'Lab 3.0' };

const SUBJECTS_A = [
  { name: 'Cálculo Diferencial', code: 'CAL', color: 1, teacher: 'Profa. Ruiz' },
  { name: 'Programación Orientada a Objetos', code: 'POO', color: 2, teacher: 'Prof. Gil' },
  { name: 'Física General', code: 'FIS', color: 3, teacher: 'Prof. Marín', notes: 'Material en el campus virtual.' },
  { name: 'Estructuras de Datos', code: 'EDA', color: 4, teacher: '' },
];
const SUBJECTS_B = [
  { name: 'Bases de Datos', code: 'BDD', color: 5, teacher: 'Profa. León' },
  { name: 'Sistemas Operativos', code: 'SOP', color: 6, teacher: '' },
  { name: 'Estadística', code: 'EST', color: 7, teacher: 'Prof. Vidal' },
  { name: 'Inglés Técnico', code: 'ING', color: 8, teacher: '' },
];

export function generateSeed(now) {
  const today = now.date;
  const todayWd = isoWeekday(today);
  // Q1 de septiembre a enero, Q2 de febrero a junio.
  const month = Number(today.slice(5, 7));
  const activeTerm = month >= 2 && month <= 6 ? 'Q2' : 'Q1';
  const otherTerm = activeTerm === 'Q1' ? 'Q2' : 'Q1';

  const subjects = [
    ...SUBJECTS_A.map((s, i) => ({ id: `seed-s${i + 1}`, notes: '', ...s, term: activeTerm })),
    ...SUBJECTS_B.map((s, i) => ({ id: `seed-s${i + 5}`, notes: '', ...s, term: otherTerm })),
  ];
  const A = subjects.slice(0, 4).map((s) => s.id);
  const B = subjects.slice(4).map((s) => s.id);

  // ---------- Bloques ----------
  const weekdays = [1, 2, 3, 4, 5];
  if (todayWd > 5) weekdays.push(todayWd);
  const blocks = [];
  for (const wd of weekdays) {
    const d = wd > 5 ? 1 : wd; // patrón del lunes para el fin de semana
    SLOTS.forEach(([start, end], slot) => {
      const type = CLASS_TYPES[(d + slot) % 3];
      const subjectId = slot < 3 ? A[(d + slot) % 4] : B[d % 4];
      blocks.push({
        id: `seed-b-${wd}-${slot}`,
        subjectId,
        weekday: wd,
        start,
        end,
        room: `${ROOM_PREFIX[type]}${d}`,
        type,
      });
    });
  }
  const blockOn = (wd, slot) => blocks.find((b) => b.id === `seed-b-${wd}-${slot}`);

  // ---------- Excepciones ----------
  const exceptions = [];
  const addException = (x) => exceptions.push({ room: '', start: '', end: '', label: '', blockId: null, activityId: null, ...x });
  const today0 = blockOn(todayWd, 0);
  const today1 = blockOn(todayWd, 1);
  if (today0) addException({ id: 'seed-x1', date: today, kind: 'cancel', blockId: today0.id });
  if (today1) addException({ id: 'seed-x2', date: today, kind: 'move', blockId: today1.id, room: 'Aula 4.02', start: '11:30', end: '13:30' });
  const tomorrow = addDays(today, 1);
  const tomorrow2 = blockOn(isoWeekday(tomorrow), 2);
  if (tomorrow2) addException({ id: 'seed-x3', date: tomorrow, kind: 'cancel', blockId: tomorrow2.id });
  const in2 = addDays(today, 2);
  const in2Block = blockOn(isoWeekday(in2), 1);
  if (in2Block) addException({ id: 'seed-x4', date: in2, kind: 'move', blockId: in2Block.id, room: 'Seminario 2' });
  addException({ id: 'seed-x5', date: addDays(today, 3), kind: 'holiday', label: 'Festivo local' });
  addException({ id: 'seed-x6', date: addDays(today, -6), kind: 'holiday', label: 'Día del centro' });
  // Las prácticas de coche (martes y jueves) se cancelan en su próxima aparición.
  const nextCarDay = [1, 2, 3, 4, 5, 6, 7].map((n) => addDays(today, n)).find((d) => [2, 4].includes(isoWeekday(d)));
  addException({ id: 'seed-x7', date: nextCarDay, kind: 'cancel', activityId: 'seed-a1' });

  // ---------- Actividades recurrentes ----------
  const activities = [
    { id: 'seed-a1', title: 'Prácticas de coche', categoryId: 'cat-driving', weekdays: [2, 4], start: '18:30', end: '19:30', room: 'Autoescuela Centro' },
    { id: 'seed-a2', title: 'Piano', categoryId: 'cat-personal', weekdays: [1, 3], start: '20:30', end: '21:15', room: '' },
  ];

  // ---------- Gimnasio ----------
  const gymRoutine = [
    { weekday: 1, name: 'Empuje', time: '19:00', rest: false },
    { weekday: 2, name: 'Pierna', time: '19:00', rest: false },
    { weekday: 3, name: 'Descanso', time: '18:00', rest: true },
    { weekday: 4, name: 'Tirón', time: '19:00', rest: false },
    { weekday: 5, name: 'Torso completo', time: '18:30', rest: false },
    { weekday: 6, name: 'Pierna y core', time: '11:00', rest: false },
    { weekday: 7, name: 'Cardio suave', time: '11:00', rest: false },
  ];
  const gymLog = [];
  for (const back of [1, 2, 4]) {
    const date = addDays(today, -back);
    const entry = gymRoutine.find((r) => r.weekday === isoWeekday(date));
    if (entry && !entry.rest) gymLog.push({ date, done: true });
  }

  // ---------- Eventos ----------
  const events = [];
  const TYPE_CATEGORY = { exam: 'cat-exam', delivery: 'cat-delivery', work: 'cat-work', defense: 'cat-defense' };
  const ms = (n, subject, type, title, offset, time, status, weight, grade, checklist = []) => {
    const id = `seed-e${String(n).padStart(2, '0')}`;
    events.push({
      id,
      title,
      categoryId: TYPE_CATEGORY[type],
      date: addDays(today, offset),
      time,
      endTime: null,
      place: '',
      notes: '',
      status,
      subjectId: subject,
      weight,
      grade,
      checklist: checklist.map(([text, done], i) => ({ id: `${id}-c${i + 1}`, text, done })),
    });
  };
  // Eventos sin asignatura ni nota.
  const personal = (n, categoryId, title, offset, time, endTime, place, status, notes = '') => {
    events.push({
      id: `seed-e${n}`, title, categoryId, date: addDays(today, offset), time, endTime, place, notes, status,
      subjectId: null, weight: 0, grade: null, checklist: [],
    });
  };

  // CAL (aprobada: acumulado 5,9; objetivo 7 alcanzable; 9 inalcanzable)
  ms(1, A[0], 'exam', 'Parcial 1', -34, '09:00', 'done', 40, 8.5);
  ms(2, A[0], 'delivery', 'Hoja de problemas 1', -20, null, 'done', 10, 9);
  ms(3, A[0], 'work', 'Trabajo de series', -12, null, 'done', 20, 8);
  ms(4, A[0], 'exam', 'Examen final', 10, '09:00', 'pending', 30, null);
  // POO (objetivo 7 y 9 inalcanzables)
  ms(5, A[1], 'delivery', 'Práctica 1', -25, '23:59', 'done', 30, 3);
  ms(6, A[1], 'exam', 'Parcial', -15, '10:00', 'done', 30, 4);
  ms(7, A[1], 'work', 'Proyecto de módulos', 4, '20:00', 'progress', 20, null, [
    ['Diseñar el diagrama de clases', true],
    ['Implementar el módulo base', false],
    ['Escribir las pruebas', false],
    ['Redactar la memoria', false],
  ]);
  ms(8, A[1], 'defense', 'Defensa del proyecto', 12, '10:30', 'pending', 20, null);
  // FIS (pesos incompletos: 70 %)
  ms(9, A[2], 'exam', 'Parcial de mecánica', 1, '09:00', 'pending', 25, null);
  ms(10, A[2], 'delivery', 'Informe de laboratorio', 0, '21:00', 'progress', 15, null, [
    ['Tomar las medidas', true],
    ['Calcular los errores', true],
    ['Redactar las conclusiones', false],
  ]);
  ms(11, A[2], 'defense', 'Defensa de prácticas', 8, '12:00', 'progress', 20, null);
  ms(12, A[2], 'work', 'Cuaderno de problemas', 15, null, 'pending', 10, null);
  // EDA (con un vencido y uno sin hora hoy)
  ms(13, A[3], 'delivery', 'Entrega árboles AVL', -3, null, 'pending', 10, null);
  ms(14, A[3], 'exam', 'Examen de grafos', 6, '16:00', 'progress', 30, null);
  ms(15, A[3], 'defense', 'Defensa del TAD', -9, '12:00', 'done', 15, 6);
  ms(16, A[3], 'delivery', 'Ejercicios de colas', 0, null, 'pending', 5, null);
  ms(17, A[3], 'exam', 'Examen final EDA', 20, '09:00', 'pending', 40, null);
  // BDD (pesos > 100 %)
  ms(18, B[0], 'exam', 'Parcial', -30, '09:00', 'done', 40, 6);
  ms(19, B[0], 'delivery', 'Modelo entidad-relación', -18, null, 'done', 30, 7);
  ms(20, B[0], 'work', 'Proyecto SQL', 18, null, 'pending', 40, null);
  // SOP (sin peso restante)
  ms(21, B[1], 'exam', 'Examen', -22, '10:00', 'done', 60, 5.5);
  ms(22, B[1], 'work', 'Scripts de shell', -10, null, 'done', 40, 8);
  // EST / ING
  ms(23, B[2], 'exam', 'Examen final', 25, '12:00', 'pending', 100, null);
  ms(24, B[3], 'delivery', 'Redacción técnica', 14, null, 'progress', 20, null);
  ms(25, B[3], 'exam', 'Prueba oral', 30, '11:00', 'pending', 30, null);
  // Sin asignatura: cita médica, carné de conducir y trámites personales.
  personal(26, 'cat-medical', 'Dentista', 2, '17:30', '18:15', 'Clínica Sur', 'pending');
  personal(27, 'cat-driving', 'Examen teórico', 9, '10:00', null, 'Tráfico', 'pending');
  personal(28, 'cat-personal', 'Renovar documentación', 5, null, null, '', 'progress', 'Llevar fotocopias.');
  personal(29, 'cat-medical', 'Revisión anual', -4, '09:30', null, 'Centro de salud', 'done');

  return {
    subjects,
    blocks,
    activities,
    exceptions,
    events,
    categories: defaultCategories(),
    gymRoutine,
    gymLog,
    // Parcial: la app solo aplica activeTerm (y gymUrl si estaba vacía); tema y objetivos no se tocan.
    prefs: { activeTerm, gymUrl: 'https://example.com/gym/' },
  };
}
