// Relaciona cada mensaje de validación con el campo del formulario al que se refiere (para marcar
// aria-invalid y enfocar el primero). Puro: devuelve «name:<atributo name>» o «id:<id del grupo de chips>».
// Un mensaje sin campo concreto devuelve null (solo se muestra en el pie).

const RULES = {
  event: [
    [/categor/i, 'id:ev-categories'],
    [/^(Escribe un título|El título)/, 'name:title'],
    [/^La fecha de fin de la repetici/, 'name:repeatUntil'],
    [/^La repetici/, 'name:repeatEvery'],
    [/^La fecha de fin/, 'name:endDate'],
    [/^La fecha/, 'name:date'],
    [/^(La hora de fin|El fin debe)/, 'name:endTime'],
    [/^La hora no/, 'name:time'],
    [/^El lugar/, 'name:place'],
    [/^Las notas/, 'name:notes'],
    [/^(El peso|Peso no)/, 'name:weight'],
    [/^(La nota|Nota no)/, 'name:grade'],
    [/^La asignatura/, 'id:ev-subjects'],
  ],
  subject: [
    [/^(Escribe el nombre|El nombre)/, 'name:name'],
    [/^(Escribe las siglas|Las siglas)/, 'name:code'],
  ],
  block: [
    [/^Elige la asignatura/, 'id:blk-subjects'],
    [/^La hora de inicio/, 'name:start'],
    [/^La hora de fin/, 'name:end'],
  ],
  activity: [
    [/^(Escribe un título|El título)/, 'name:title'],
    [/^Elige una categor/, 'id:act-categories'],
    [/^Elige al menos un día/, 'id:act-days'],
    [/^La hora de inicio/, 'name:start'],
    [/^(La hora de fin|El fin debe)/, 'name:end'],
    [/^El lugar/, 'name:room'],
  ],
  exception: [
    [/^La fecha/, 'name:date'],
    [/^(Elige qué|Nada ese día)/, 'id:exc-targets'],
    [/^Indica el aula/, 'name:room'],
    [/^La hora de inicio/, 'name:start'],
    [/^(La hora de fin|El fin debe)/, 'name:end'],
    [/^Ya existe/, 'id:exc-targets'],
  ],
  category: [
    [/^(Escribe el nombre|El nombre)/, 'name:name'],
    [/^Elige un icono/, 'id:cat-icons'],
    [/^Elige un color/, 'id:cat-colors'],
  ],
  period: [
    [/^El nombre/, 'name:name'],
    [/^Elige el cuatrimestre/, 'id:per-terms'],
    [/^La fecha de inicio/, 'name:start'],
    [/^(La fecha de fin|El fin es anterior|El periodo)/, 'name:end'],
  ],
  quickadd: [
    [/categor/i, 'id:qa-categories'],
    [/^(Escribe un título|El título)/, 'name:title'],
    [/^La fecha/, 'name:date'],
    [/^La hora/, 'name:time'],
  ],
};

export function fieldFor(entity, message) {
  for (const [pattern, target] of RULES[entity] ?? []) if (pattern.test(message)) return target;
  return null;
}
