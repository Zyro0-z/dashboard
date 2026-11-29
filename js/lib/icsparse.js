// Lector de iCalendar (.ics, RFC 5545), estricto y puro: solo lee texto y devuelve datos. No ejecuta, no abre enlaces, no
// interpreta HTML ni adjuntos (ATTACH, URL, alarmas con ACTION distinta de DISPLAY se ignoran).
//
// Soporta: líneas plegadas, escapes de TEXT (\\ \; \, \n), parámetros entrecomillados, VALUE=DATE, hora flotante, UTC (Z),
// TZID con IANA (Intl) o con el VTIMEZONE del propio fichero (reglas anuales «n-ésimo día de la semana de un mes»),
// DTEND o DURATION, EXDATE, RECURRENCE-ID (ocurrencia movida) y RRULE básica (WEEKLY/MONTHLY/YEARLY, INTERVAL, UNTIL, COUNT;
// WEEKLY con BYDAY → un evento por día; DAILY o reglas finitas que no caben se expanden hasta ICS_MAX_EXPANDED).
// Todo se convierte a la hora local del dispositivo (la app no maneja zonas).

import { ICS_MAX_BYTES, ICS_MAX_EVENTS, ICS_MAX_EXPANDED, MAX_SPAN_DAYS } from './constants.js';
import {
  addDays, daysInMonth, diffDays, formatDate, isoWeekday, isValidDate, isValidTime, parseDate,
} from './dates.js';
import { localOfMs, utcWallOfMs, zoneOffsetMinutes } from './clock.js';
import { nthStart } from './events.js';

const pad = (n) => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;

// ---------- Líneas y propiedades ----------

/** Desplega (RFC 5545 §3.1) y separa en líneas, descartando caracteres de control. */
export function unfold(text) {
  return String(text)
    .replace(/^﻿/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    // eslint-disable-next-line no-control-regex
    .map((line) => line.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ''))
    .filter((line) => line.trim() !== '');
}

export function unescapeText(value) {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c !== '\\' || i === value.length - 1) {
      out += c;
      continue;
    }
    const next = value[++i];
    out += next === 'n' || next === 'N' ? '\n' : next;
  }
  return out;
}

/** 'NOMBRE;P=1;Q="a;b":valor' → { name, params: Map, value } o null si no es una propiedad. */
export function parseProperty(line) {
  let i = 0;
  let inQuote = false;
  let colon = -1;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = [];
  let current = '';
  inQuote = false;
  for (const c of head) {
    if (c === '"') inQuote = !inQuote;
    if (c === ';' && !inQuote) {
      parts.push(current);
      current = '';
    } else current += c;
  }
  parts.push(current);
  const name = parts[0].toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(name)) return null;
  const params = new Map();
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params.set(p.slice(0, eq).toUpperCase(), p.slice(eq + 1).replace(/^"|"$/g, ''));
  }
  return { name, params, value };
}

/** Árbol de componentes: [{ type, props: [{name, params, value}], nodes: [] }]. Lanza si no está bien anidado. */
function buildTree(lines) {
  const root = { type: 'ROOT', props: [], nodes: [] };
  const stack = [root];
  for (const line of lines) {
    const prop = parseProperty(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      const node = { type: prop.value.toUpperCase(), props: [], nodes: [] };
      stack.at(-1).nodes.push(node);
      stack.push(node);
    } else if (prop.name === 'END') {
      if (stack.length < 2 || stack.at(-1).type !== prop.value.toUpperCase()) throw new Error('Estructura no válida.');
      stack.pop();
    } else stack.at(-1).props.push(prop);
  }
  if (stack.length !== 1) throw new Error('Estructura no válida.');
  return root;
}

const first = (node, name) => node.props.find((p) => p.name === name) ?? null;
const all = (node, name) => node.props.filter((p) => p.name === name);

// ---------- Fechas, zonas y horas ----------

const DATE_RE = /^(\d{4})(\d{2})(\d{2})$/;
const DATETIME_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/;

/** { date:'YYYY-MM-DD', time:'HH:MM'|null, utc:boolean, tzid } o null. */
export function parseDateValue(prop) {
  if (!prop) return null;
  const raw = prop.value.trim();
  const d = DATE_RE.exec(raw);
  if (d) {
    const date = `${d[1]}-${d[2]}-${d[3]}`;
    return isValidDate(date) ? { date, time: null, utc: false, tzid: null, allDay: true } : null;
  }
  const t = DATETIME_RE.exec(raw);
  if (!t) return null;
  const date = `${t[1]}-${t[2]}-${t[3]}`;
  const time = `${t[4]}:${t[5]}`;
  if (!isValidDate(date) || !isValidTime(time)) return null;
  return { date, time, utc: Boolean(t[7]), tzid: prop.params.get('TZID') ?? null, allDay: false };
}

const wallToMs = (date, time) => {
  const { y, m, d } = parseDate(date);
  const [h, min] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, min);
};

const msToWall = utcWallOfMs;

/** Minutos al este de UTC de una zona IANA en un instante; null si la zona no existe. */
const ianaOffset = zoneOffsetMinutes;

function ianaToUtc(date, time, tz) {
  const wall = wallToMs(date, time);
  const o1 = ianaOffset(tz, wall);
  if (o1 === null) return null;
  let utc = wall - o1 * 60_000;
  const o2 = ianaOffset(tz, utc);
  if (o2 !== o1) utc = wall - o2 * 60_000;
  return utc;
}

const offsetMinutes = (text) => {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(text.trim());
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : null;
};

/** n-ésimo día de la semana (iso 1–7) de un mes; n negativo cuenta desde el final. */
function nthWeekday(y, m, iso, n) {
  if (n > 0) {
    const firstIso = isoWeekday(formatDate({ y, m, d: 1 }));
    return 1 + ((iso - firstIso + 7) % 7) + 7 * (n - 1);
  }
  const last = daysInMonth(y, m);
  const lastIso = isoWeekday(formatDate({ y, m, d: last }));
  return last - ((lastIso - iso + 7) % 7) - 7 * (-n - 1);
}

const ICS_DAYS = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

/** Zonas definidas en el fichero: Map(tzid → [{ at: ms (hora de pared), to: minutos }]) con las transiciones de cada año. */
function readTimezones(root) {
  const zones = new Map();
  for (const vtz of root.nodes.filter((c) => c.type === 'VTIMEZONE')) {
    const tzid = first(vtz, 'TZID')?.value;
    if (!tzid) continue;
    const comps = vtz.nodes
      .filter((c) => c.type === 'STANDARD' || c.type === 'DAYLIGHT')
      .map((c) => {
        const start = parseDateValue(first(c, 'DTSTART'));
        const to = offsetMinutes(first(c, 'TZOFFSETTO')?.value ?? '');
        const from = offsetMinutes(first(c, 'TZOFFSETFROM')?.value ?? '');
        const rule = first(c, 'RRULE') ? parseRule(first(c, 'RRULE').value) : null;
        return start && to !== null ? { start, to, from, rule } : null;
      })
      .filter(Boolean);
    if (comps.length) zones.set(tzid, comps);
  }
  return zones;
}

function zoneOffsetAt(comps, date, time) {
  const wall = wallToMs(date, time);
  const year = parseDate(date).y;
  const transitions = [];
  for (const c of comps) {
    const [h, min] = (c.start.time ?? '00:00').split(':').map(Number);
    if (c.rule && c.rule.freq === 'YEARLY' && c.rule.bymonth && c.rule.byday.length === 1 && c.rule.byday[0].n) {
      for (let y = year - 1; y <= year + 1; y++) {
        if (y < parseDate(c.start.date).y) continue;
        const d = nthWeekday(y, c.rule.bymonth, c.rule.byday[0].iso, c.rule.byday[0].n);
        transitions.push({ at: Date.UTC(y, c.rule.bymonth - 1, d, h, min), to: c.to });
      }
    } else {
      transitions.push({ at: wallToMs(c.start.date, c.start.time ?? '00:00'), to: c.to });
    }
  }
  transitions.sort((a, b) => a.at - b.at);
  const before = transitions.filter((t) => t.at <= wall);
  if (before.length) return before.at(-1).to;
  return comps[0].from ?? comps[0].to;
}

/** Hora local del dispositivo de un instante UTC (se puede inyectar en pruebas). */
export const deviceLocal = localOfMs;

/** Convierte un valor de fecha-hora del fichero a hora local. `note.converted` cuenta conversiones; `note.unknownZone` zonas sin resolver. */
function toLocalValue(value, zones, toLocal, note) {
  if (!value || value.allDay || !value.time) return value;
  let utc = null;
  if (value.utc) utc = wallToMs(value.date, value.time);
  else if (value.tzid) {
    const comps = zones.get(value.tzid);
    if (comps) utc = wallToMs(value.date, value.time) - zoneOffsetAt(comps, value.date, value.time) * 60_000;
    else utc = ianaToUtc(value.date, value.time, value.tzid);
    if (utc === null) {
      note.unknownZone += 1;
      return { ...value, tzid: null };
    }
  }
  if (utc === null) return value; // flotante: ya es local
  const local = toLocal(utc);
  if (local.date !== value.date || local.time !== value.time) note.converted += 1;
  return { ...value, date: local.date, time: local.time, utc: false };
}

function parseDuration(text) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text.trim());
  if (!m) return null;
  const n = (v) => Number(v ?? 0);
  const minutes = n(m[2]) * 7 * 1440 + n(m[3]) * 1440 + n(m[4]) * 60 + n(m[5]) + Math.floor(n(m[6]) / 60);
  return m[1] === '-' ? -minutes : minutes;
}

// ---------- RRULE ----------

export function parseRule(text) {
  const rule = { freq: null, interval: 1, until: null, count: null, byday: [], bymonth: null, bymonthday: [], other: false };
  for (const part of text.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const key = part.slice(0, eq).toUpperCase();
    const val = part.slice(eq + 1);
    if (key === 'FREQ') rule.freq = val.toUpperCase();
    else if (key === 'INTERVAL') rule.interval = Number(val);
    else if (key === 'COUNT') rule.count = Number(val);
    else if (key === 'UNTIL') rule.until = parseDateValue({ value: val, params: new Map() });
    else if (key === 'BYMONTH') rule.bymonth = Number(val.split(',')[0]);
    else if (key === 'BYMONTHDAY') rule.bymonthday = val.split(',').map(Number);
    else if (key === 'BYDAY') {
      rule.byday = val.split(',').map((d) => {
        const m = /^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(d.toUpperCase());
        return m ? { n: m[1] ? Number(m[1]) : 0, iso: ICS_DAYS[m[2]] } : null;
      }).filter(Boolean);
    } else if (key !== 'WKST') rule.other = true; // BYSETPOS, BYWEEKNO, BYHOUR…
  }
  return rule;
}

/**
 * Traduce una regla a lo que sabe la app. Devuelve { repeats: [{freq, every, until}], expand: boolean, unsupported: boolean }.
 * `repeats` tiene un elemento por «serie» (WEEKLY con varios días → una por día; el día base lo fija la fecha de inicio).
 */
function ruleToRepeat(rule, start) {
  const out = { repeats: [], weekdays: null, expand: false, unsupported: false };
  if (!rule.freq || !Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 99 || rule.other) {
    out.unsupported = true;
    return out;
  }
  const until = rule.until?.date ?? null;
  const base = { every: rule.interval, until, count: rule.count };
  const startIso = isoWeekday(start);
  const startDay = parseDate(start).d;
  if (rule.freq === 'WEEKLY') {
    const days = rule.byday.length ? [...new Set(rule.byday.map((d) => d.iso))] : [startIso];
    if (rule.byday.some((d) => d.n)) out.unsupported = true;
    else if (days.length === 1 && days[0] === startIso) out.repeats.push({ freq: 'weekly', ...base });
    else {
      out.weekdays = days;
      out.repeats.push({ freq: 'weekly', ...base });
    }
  } else if (rule.freq === 'MONTHLY') {
    const day = rule.bymonthday.length === 1 ? rule.bymonthday[0] : startDay;
    if (rule.byday.length || rule.bymonthday.length > 1 || day !== startDay) out.unsupported = true;
    else out.repeats.push({ freq: 'monthly', ...base });
  } else if (rule.freq === 'YEARLY') {
    const m = parseDate(start).m;
    if (rule.byday.length || rule.bymonthday.length > 1 || (rule.bymonth && rule.bymonth !== m) || (rule.bymonthday[0] && rule.bymonthday[0] !== startDay)) out.unsupported = true;
    else out.repeats.push({ freq: 'yearly', ...base });
  } else if (rule.freq === 'DAILY') {
    out.expand = true;
    out.repeats.push({ freq: 'daily', ...base });
  } else out.unsupported = true;
  return out;
}

/** Fecha de la n-ésima repetición (0 = la primera) de una serie semanal/mensual/anual/diaria. */
function nthDate(start, spec, k) {
  if (spec.freq === 'daily') return addDays(start, spec.every * k);
  return nthStart({ date: start, repeat: { freq: spec.freq, every: spec.every } }, k);
}

/** Fecha final (inclusive) de una serie con COUNT, o su UNTIL. */
function resolveUntil(start, spec) {
  if (spec.count) return nthDate(start, spec, spec.count - 1);
  return spec.until;
}

// ---------- Eventos ----------

/**
 * @param {string} text contenido del .ics
 * @param {{toLocal?: (ms:number)=>{date:string,time:string}, maxBytes?:number, maxEvents?:number}} [options]
 * @returns {{ok:boolean, error?:string, calendarName:string, events:object[], skipped:{cancelled:number, invalid:{title:string, reason:string}[], unsupported:number}, notes:{converted:number, unknownZone:number, truncated:number, expanded:number, unsupportedRepeat:number}}}
 *   cada evento: { uid, title, notes, place, categories, date, endDate, time, endTime, repeat:{freq,every,until}|null, exceptions:[{date,kind,toDate,start,end}] }
 */
export function parseICS(text, { toLocal = deviceLocal, maxBytes = ICS_MAX_BYTES, maxEvents = ICS_MAX_EVENTS } = {}) {
  const empty = { calendarName: '', events: [], skipped: { cancelled: 0, invalid: [], unsupported: 0 }, notes: { converted: 0, unknownZone: 0, truncated: 0, expanded: 0, unsupportedRepeat: 0 } };
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'El archivo está vacío.', ...empty };
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, error: 'El archivo es demasiado grande.', ...empty };
  let root;
  try {
    root = buildTree(unfold(text));
  } catch {
    return { ok: false, error: 'El archivo no es un calendario válido.', ...empty };
  }
  const calendar = root.nodes.find((c) => c.type === 'VCALENDAR');
  if (!calendar) return { ok: false, error: 'El archivo no es un calendario válido.', ...empty };
  const vevents = calendar.nodes.filter((c) => c.type === 'VEVENT');
  if (vevents.length > maxEvents) return { ok: false, error: 'Demasiados eventos.', ...empty };

  const zones = readTimezones(calendar);
  const result = { ok: true, calendarName: unescapeText(first(calendar, 'X-WR-CALNAME')?.value ?? '').slice(0, 80), events: [], skipped: { cancelled: 0, invalid: [], unsupported: 0 }, notes: empty.notes };
  const { notes, skipped } = result;
  const clip = (value, max) => {
    if (value.length > max) notes.truncated += 1;
    return value.slice(0, max);
  };
  const invalid = (title, reason) => skipped.invalid.push({ title: title.slice(0, 60), reason });

  const overrides = []; // RECURRENCE-ID
  const bases = [];

  for (const v of vevents) {
    const title = unescapeText(first(v, 'SUMMARY')?.value ?? '').trim();
    const status = first(v, 'STATUS')?.value.toUpperCase();
    if (status === 'CANCELLED') {
      skipped.cancelled += 1;
      continue;
    }
    const startRaw = parseDateValue(first(v, 'DTSTART'));
    if (!startRaw) {
      invalid(title || 'Sin título', 'fecha');
      continue;
    }
    if (!title) {
      invalid('Sin título', 'título');
      continue;
    }
    const start = toLocalValue(startRaw, zones, toLocal, notes);
    let endRaw = parseDateValue(first(v, 'DTEND'));
    const durationProp = first(v, 'DURATION');
    let end = null;
    if (endRaw) end = toLocalValue(endRaw, zones, toLocal, notes);
    else if (durationProp) {
      const minutes = parseDuration(durationProp.value);
      if (minutes !== null && minutes >= 0) {
        if (start.allDay) end = { date: addDays(start.date, Math.max(1, Math.ceil(minutes / 1440))), time: null, allDay: true };
        else {
          const wall = msToWall(wallToMs(start.date, start.time) + minutes * 60_000);
          end = { ...wall, allDay: false };
        }
      }
    }

    // Fin → endDate/endTime
    let endDate = null;
    let endTime = null;
    if (end) {
      if (start.allDay) {
        const lastDay = addDays(end.date, -1); // DTEND de día completo es exclusivo
        if (lastDay > start.date) endDate = lastDay;
      } else if (!end.allDay) {
        if (end.date > start.date) {
          endDate = end.date;
          endTime = end.time;
        } else if (end.date === start.date && end.time > start.time) endTime = end.time;
        if (endDate && endTime === '00:00') {
          // 22:00–00:00 del día siguiente: termina a medianoche, no empieza otro día.
          endDate = addDays(endDate, -1) > start.date ? addDays(endDate, -1) : null;
          endTime = endDate ? '23:59' : null;
        }
      }
    }
    if (endDate && diffDays(start.date, endDate) >= MAX_SPAN_DAYS) {
      invalid(title, 'duración');
      continue;
    }

    const record = {
      uid: (first(v, 'UID')?.value ?? '').trim(),
      title: clip(title, 120),
      notes: clip(unescapeText(first(v, 'DESCRIPTION')?.value ?? '').trim(), 500),
      place: clip(unescapeText(first(v, 'LOCATION')?.value ?? '').trim(), 80),
      categories: all(v, 'CATEGORIES').flatMap((p) => p.value.split(',').map((c) => unescapeText(c).trim()).filter(Boolean)).slice(0, 5),
      date: start.date,
      endDate,
      time: start.allDay ? null : start.time,
      endTime: start.allDay ? null : endTime,
      repeat: null,
      exceptions: [],
      _rule: first(v, 'RRULE')?.value ?? null,
      _exdates: all(v, 'EXDATE').flatMap((p) => p.value.split(',').map((x) => toLocalValue(parseDateValue({ value: x.trim(), params: p.params }), zones, toLocal, notes)).filter(Boolean)),
      _recurrenceId: first(v, 'RECURRENCE-ID') ? toLocalValue(parseDateValue(first(v, 'RECURRENCE-ID')), zones, toLocal, notes) : null,
    };
    if (record._recurrenceId) overrides.push(record);
    else bases.push(record);
  }

  // Reglas de repetición → series
  for (const base of bases) {
    const ruleText = base._rule;
    const exdates = new Set(base._exdates.map((x) => x.date));
    delete base._rule;
    if (!ruleText) {
      result.events.push(base);
      continue;
    }
    const rule = parseRule(ruleText);
    const plan = ruleToRepeat(rule, base.date);
    if (plan.unsupported || !plan.repeats.length) {
      notes.unsupportedRepeat += 1;
      result.events.push(base);
      continue;
    }
    const spec = plan.repeats[0];
    const until = resolveUntil(base.date, spec);
    const spanDays = base.endDate ? diffDays(base.date, base.endDate) : 0;

    if (plan.expand || plan.weekdays) {
      // Daily o varios días a la semana: una serie por día de la semana (infinita) o eventos sueltos (finita).
      if (plan.weekdays && rule.count) {
        // COUNT cuenta ocurrencias de todos los días: se enumeran una a una desde el inicio.
        const startMonday = addDays(base.date, -(isoWeekday(base.date) - 1));
        let count = 0;
        for (let day = 0; count < Math.min(rule.count, ICS_MAX_EXPANDED) && day < 366 * 3; day++) {
          const date = addDays(base.date, day);
          if (!plan.weekdays.includes(isoWeekday(date))) continue;
          if (Math.floor(diffDays(startMonday, date) / 7) % spec.every !== 0) continue;
          count += 1;
          if (exdates.has(date)) continue;
          result.events.push({ ...base, date, endDate: base.endDate ? addDays(date, spanDays) : null, uid: `${base.uid}#${date}`, exceptions: [] });
          notes.expanded += 1;
        }
        continue;
      }
      if (plan.weekdays && !plan.expand) {
        const finite = Boolean(until);
        for (const iso of plan.weekdays) {
          const firstDate = addDays(base.date, (iso - isoWeekday(base.date) + 7) % 7);
          const clone = { ...base, date: firstDate, endDate: base.endDate ? addDays(firstDate, spanDays) : null, uid: `${base.uid}#${iso}`, exceptions: [] };
          clone.repeat = { freq: 'weekly', every: spec.every, until: finite ? until : null };
          clone.exceptions = [...exdates].filter((d) => isoWeekday(d) === iso).map((d) => ({ date: d, kind: 'cancel' }));
          result.events.push(clone);
          notes.expanded += 1;
        }
        continue;
      }
      // DAILY: eventos sueltos hasta el límite
      if (!until) {
        notes.unsupportedRepeat += 1;
        result.events.push(base);
        continue;
      }
      let count = 0;
      for (let k = 0; count < ICS_MAX_EXPANDED; k++) {
        const date = nthDate(base.date, spec, k);
        if (date > until) break;
        if (exdates.has(date)) continue;
        result.events.push({ ...base, date, endDate: base.endDate ? addDays(date, spanDays) : null, uid: `${base.uid}#${date}`, exceptions: [] });
        count += 1;
      }
      notes.expanded += count;
      continue;
    }

    base.repeat = { freq: spec.freq, every: spec.every, until: until ?? null };
    base.exceptions = [...exdates].map((d) => ({ date: d, kind: 'cancel' }));
    result.events.push(base);
  }

  // Ocurrencias movidas (RECURRENCE-ID): la ocurrencia original pasa a la nueva fecha/hora
  for (const o of overrides) {
    const target = result.events.find((e) => e.uid === o.uid && e.repeat);
    if (!target) {
      result.events.push(o);
      continue;
    }
    target.exceptions.push({ date: o._recurrenceId.date, kind: 'move', toDate: o.date, start: o.time ?? '', end: o.endTime ?? '', room: o.place });
  }
  for (const e of result.events) {
    delete e._exdates;
    delete e._recurrenceId;
    delete e._rule;
  }
  return result;
}
