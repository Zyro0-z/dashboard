// CC-044: festivos precargados (datos oficiales) y su plan de alta.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDB } from './helpers/fake-idb.js';
import { HOLIDAYS, HOLIDAY_SCOPES, holidayYears, planHolidays } from '../js/lib/holidays.js';
import { isoWeekday, isValidDate } from '../js/lib/dates.js';
import { validateException } from '../js/lib/model.js';

test('todas las fechas son válidas, únicas por ámbito y ninguna cae en fin de semana', () => {
  for (const year of holidayYears()) {
    const seen = new Set();
    for (const scope of HOLIDAY_SCOPES) {
      for (const [md, label] of HOLIDAYS[year][scope]) {
        const date = `${year}-${md}`;
        assert.equal(isValidDate(date), true, date);
        assert.ok(label.length > 0 && label.length <= 40, label);
        assert.equal(seen.has(date), false, `repetida ${date}`);
        seen.add(date);
        // 1 de mayo y 25 de diciembre de 2027 son sábado (Decreto 7/2026) y se listan; el resto, entre semana.
        if (!(year === 2027 && ['05-01', '12-25'].includes(md))) assert.ok(isoWeekday(date) <= 5, `${date} cae en fin de semana`);
      }
    }
  }
});

test('fechas clave contrastadas con el BOE: Viernes Santo, Jueves Santo y traslados de CyL', () => {
  const d = (y, s) => HOLIDAYS[y][s].map(([md]) => md);
  assert.ok(d(2026, 'national').includes('04-03') && d(2026, 'region').includes('04-02'));
  assert.ok(d(2027, 'national').includes('03-26') && d(2027, 'region').includes('03-25'));
  assert.deepEqual([d(2026, 'region').includes('11-02'), d(2026, 'region').includes('12-07')], [true, true]);
  assert.ok(d(2027, 'region').includes('08-16'));
  assert.deepEqual(HOLIDAYS[2026].local.map(([md]) => md), ['02-02', '09-02']);
  assert.deepEqual(holidayYears(), [2026, 2027]);
});

test('plan: ámbitos elegibles, ids estables, válidas, sin duplicar lo existente y sin años desconocidos', () => {
  const all = planHolidays(2026, HOLIDAY_SCOPES);
  assert.equal(all.total, 13);
  assert.equal(all.toAdd.length, 13);
  assert.ok(all.toAdd.every((x) => validateException(x).length === 0));
  assert.deepEqual(all.toAdd.map((x) => x.id), all.toAdd.map((x) => `hol-${x.date}`));
  assert.deepEqual(planHolidays(2026, ['national']).toAdd.length, 7);
  assert.deepEqual(planHolidays(2026, ['local']).toAdd.map((x) => x.date), ['2026-02-02', '2026-09-02']);
  const again = planHolidays(2026, HOLIDAY_SCOPES, all.toAdd);
  assert.deepEqual([again.toAdd.length, again.existing], [0, 13]);
  const withDeleted = planHolidays(2026, ['local'], [{ date: '2026-02-02', kind: 'holiday', deletedAt: 5 }]);
  assert.equal(withDeleted.toAdd.length, 2, 'un festivo borrado se puede volver a añadir');
  assert.deepEqual(planHolidays(2030, HOLIDAY_SCOPES), { toAdd: [], existing: 0, total: 0 });
});

const idb = installFakeIndexedDB();
const store = await import('../js/state/store.js');
beforeEach(async () => {
  idb.forceClose();
  idb.reset();
  globalThis.localStorage.clear();
  await store.init();
});

test('añadir festivos: quedan como excepciones editables, no se duplican y «Deshacer» los quita', async () => {
  const plan = planHolidays(2026, HOLIDAY_SCOPES, store.state.exceptions);
  const undo = await store.addHolidays(plan.toAdd);
  assert.equal(store.state.exceptions.filter((x) => x.kind === 'holiday').length, 13);
  const edited = { ...store.state.exceptions.find((x) => x.date === '2026-09-02'), label: 'Mi festivo' };
  await store.saveException(edited);
  assert.equal(planHolidays(2026, HOLIDAY_SCOPES, store.state.exceptions).toAdd.length, 0);
  await undo();
  assert.equal(store.state.exceptions.filter((x) => x.kind === 'holiday').length, 0);
});
