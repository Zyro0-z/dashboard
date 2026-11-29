import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldFor } from '../js/lib/fieldmap.js';
import {
  validateActivity, validateBlock, validateCategory, validateEvent, validateException, validateSubject,
} from '../js/lib/model.js';

test('AG-010: cada error de los validadores de campo se asocia a un campo', () => {
  const cases = [
    ['event', validateEvent({ id: 'e', categoryId: '', title: '', date: 'x', time: '99', endTime: '08:00', place: 'p'.repeat(81), notes: 'n'.repeat(501), status: 'x', subjectId: '', weight: 200, grade: 11, checklist: [] }), 'Falta el identificador|Elige el estado'],
    ['subject', validateSubject({ id: 's', name: '', code: '', color: 0, term: 'Q3' }), 'Elige un color|Elige el cuatrimestre'],
    ['block', validateBlock({ id: 'b', subjectId: '', weekday: 9, start: 'x', end: 'y', type: 'z' }), 'Elige el día|Elige el tipo'],
    ['activity', validateActivity({ id: 'a', title: '', categoryId: '', weekdays: [], start: 'x', end: 'y', room: 'r'.repeat(61) }), '^$'],
    ['exception', validateException({ id: 'x', date: 'x', kind: 'move', blockId: '', activityId: '', room: '', start: 'z', end: 'w' }), 'Elige el tipo'],
    ['category', validateCategory({ id: 'c', name: '', icon: 'x', color: 99, emphasis: 'x', graded: true, order: 0 }), 'Elige la prioridad'],
  ];
  for (const [entity, errors, allowed] of cases) {
    assert.ok(errors.length > 0, entity);
    for (const message of errors) {
      if (new RegExp(allowed).test(message)) continue; // sin campo propio (selectores de una sola opción)
      assert.ok(fieldFor(entity, message), `${entity}: «${message}» sin campo`);
    }
  }
});

test('AG-010: ejemplos concretos y mensajes sin campo', () => {
  assert.equal(fieldFor('event', 'Escribe un título.'), 'name:title');
  assert.equal(fieldFor('event', 'Nota no válida.'), 'name:grade');
  assert.equal(fieldFor('event', 'Elige una categoría.'), 'id:ev-categories');
  assert.equal(fieldFor('block', 'Elige la asignatura.'), 'id:blk-subjects');
  assert.equal(fieldFor('event', 'Mensaje desconocido'), null);
  assert.equal(fieldFor('nada', 'x'), null);
});
