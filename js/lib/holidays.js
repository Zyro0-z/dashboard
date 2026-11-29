// Festivos precargados (CC-044): nacionales, de Castilla y León y locales de Palencia. Son excepciones `holiday` normales:
// después se editan o se borran como cualquier otra. Las fechas SOLO salen de fuentes oficiales y solo hay los años listados.
//
// Fuentes (leídas en origen; ver README):
//  - 2026 nacional y CyL: BOE núm. 282, 24-11-2025, Resolución de 18-11-2025 (calendario de días inhábiles AGE 2026, anexo, que
//    recoge la Resolución de 17-10-2025 de la DG de Trabajo), BOE-A-2025-23702.
//  - 2027 nacional y CyL: BOE núm. 284, 14-11-2026, Resolución de 5-11-2026 (días inhábiles AGE 2027, anexo, sobre la
//    Resolución de 8-10-2026 de la DG de Trabajo), BOE-A-2026-23826; 1 de mayo y 25 de diciembre (sábado, no figuran en el anexo)
//    del Decreto 7/2026, de 26 de marzo, BOCYL núm. 61 de 30-03-2026.
//  - Palencia (locales): Ayuntamiento de Palencia, «Calendario Laboral»; 2026: Boletín Oficial de Palencia nº 112 de
//    17-09-2025; 2027: Boletín Oficial de Palencia nº 83 de 13-07-2026.
// Los festivos que caen en sábado o domingo y no se trasladan no se listan (no afectan a un horario de lunes a viernes).

export const HOLIDAY_SCOPES = ['national', 'region', 'local'];
export const HOLIDAY_SCOPE_LABELS = { national: 'Nacional', region: 'Castilla y León', local: 'Palencia' };

export const HOLIDAYS = {
  2026: {
    national: [
      ['01-01', 'Año Nuevo'], ['01-06', 'Epifanía del Señor'], ['04-03', 'Viernes Santo'], ['05-01', 'Fiesta del Trabajo'],
      ['10-12', 'Fiesta Nacional de España'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad'],
    ],
    region: [
      ['04-02', 'Jueves Santo'], ['04-23', 'Día de Castilla y León'], ['11-02', 'Todos los Santos (trasladado)'], ['12-07', 'Constitución (trasladado)'],
    ],
    local: [['02-02', 'Virgen de la Calle'], ['09-02', 'San Antolín']],
  },
  2027: {
    national: [
      ['01-01', 'Año Nuevo'], ['01-06', 'Epifanía del Señor'], ['03-26', 'Viernes Santo'], ['05-01', 'Fiesta del Trabajo'],
      ['10-12', 'Fiesta Nacional de España'], ['11-01', 'Todos los Santos'], ['12-06', 'Constitución'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad'],
    ],
    region: [['03-25', 'Jueves Santo'], ['04-23', 'Día de Castilla y León'], ['08-16', 'Asunción (trasladado)']],
    local: [['02-02', 'Virgen de la Calle'], ['09-02', 'San Antolín']],
  },
};

export const holidayYears = () => Object.keys(HOLIDAYS).map(Number).sort((a, b) => a - b);

/** Id estable por fecha: dos dispositivos que añaden los mismos festivos producen los mismos registros. */
export const holidayId = (date) => `hol-${date}`;

/**
 * Festivos a añadir.
 * @param {number} year
 * @param {string[]} scopes subconjunto de HOLIDAY_SCOPES
 * @param {object[]} exceptions excepciones vivas actuales (un día que ya tiene festivo no se duplica)
 * @returns {{toAdd: object[], existing: number, total: number}}
 */
export function planHolidays(year, scopes, exceptions = []) {
  const table = HOLIDAYS[year];
  if (!table) return { toAdd: [], existing: 0, total: 0 };
  const taken = new Set(exceptions.filter((x) => x.kind === 'holiday' && typeof x.deletedAt !== 'number').map((x) => x.date));
  const byDate = new Map();
  for (const scope of HOLIDAY_SCOPES) {
    if (!scopes.includes(scope)) continue;
    for (const [md, label] of table[scope]) {
      const date = `${year}-${md}`;
      if (!byDate.has(date)) byDate.set(date, label); // coinciden: gana el más general
    }
  }
  const toAdd = [];
  let existing = 0;
  for (const [date, label] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    if (taken.has(date)) {
      existing += 1;
      continue;
    }
    toAdd.push({
      id: holidayId(date), date, kind: 'holiday', blockId: null, activityId: null, eventId: null, toDate: null, room: '', start: '', end: '', label,
    });
  }
  return { toAdd, existing, total: byDate.size };
}
