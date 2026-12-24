import { columnRules, tighter } from './columnRules.js';
import { readOutputFields } from './promptOutput.js';
import { fixSchema } from './schemaFix.js';

const INTEGERS = [
  [/^(?:smallint|int2|smallserial|serial2)$/, 32767], [/^(?:integer|int|int4|serial|serial4)$/, 2147483647], [/^(?:bigint|int8|bigserial|serial8)$/, 2 ** 63],
];
const BOOLEAN_WORDS = ['true', 'false', 't', 'f', 'yes', 'no', 'y', 'n', 'on', 'off', '1', '0'];
const HOLDS = {
  text: 'text', integer: 'whole numbers', number: 'numbers', boolean: 'true or false', json: 'JSON', timestamp: 'a date and time',
  date: 'a date', time: 'a time', uuid: 'a UUID', enum: 'one of a fixed set of values', array: 'a list',
};
const RETURNS = { string: 'text', integer: 'a whole number', number: 'a number', boolean: 'true or false', object: 'an object', array: 'a list' };
const FORMATS = { timestamp: ['date-time', 'date'], date: ['date', 'date-time'], time: ['time'], uuid: ['uuid'] };
const LOOKS_LIKE = {
  timestamp: /^\d{4}-\d\d-\d\d/, date: /^\d{4}-\d\d-\d\d/, time: /^\d\d:\d\d/, uuid: /^\{?[\da-f]{8}-?(?:[\da-f]{4}-?){3}[\da-f]{12}\}?$/i,
};
const ANSWER_TYPES = { text: 'string', integer: 'integer', number: 'number', boolean: 'boolean', timestamp: 'string', date: 'string', time: 'string', uuid: 'string', enum: 'string' };
const FORMAT_LENGTH = { uuid: 36, date: 10, 'date-time': 35, time: 18 };

/** What a PostgreSQL type stores, with the limits the type itself sets. */
export function columnKind(type, enums = {}) {
  const name = String(type || '').replace(/^"|"$/g, '');
  if (enums[name]) return { kind: 'enum' };
  if (name.endsWith('[]')) return { kind: 'array', item: name.slice(0, -2) };
  const plain = name.toLowerCase().replace(/\s*\([^)]*\)/, '').trim(), size = name.match(/\(\s*(\d+)\s*(?:,\s*(\d+))?\s*\)/);
  for (const [pattern, limit] of INTEGERS) if (pattern.test(plain)) return { kind: 'integer', limit };
  if (/^(?:numeric|decimal)$/.test(plain)) {
    const scale = size ? Number(size[2] || 0) : undefined;
    // The largest value that still fits after rounding, such as 999.99 for numeric(5,2).
    return { kind: 'number', scale, limit: size ? Number((10 ** (Number(size[1]) - scale) - 10 ** -scale).toFixed(scale)) : Infinity };
  }
  if (/^(?:real|float|float4|float8|double precision)$/.test(plain)) return { kind: 'number', limit: Infinity };
  if (/^(?:text|citext|name|varchar|character varying|char|character|bpchar)$/.test(plain)) return { kind: 'text' };
  if (/^bool(?:ean)?$/.test(plain)) return { kind: 'boolean' };
  if (/^jsonb?$/.test(plain)) return { kind: 'json' };
  if (/^timestamp/.test(plain)) return { kind: 'timestamp' };
  if (/^time/.test(plain)) return { kind: 'time' };
  if (plain === 'date' || plain === 'uuid') return { kind: plain };
  return { kind: 'other' };
}

const listed = (values) => {
  const shown = values.slice(0, 8).map((v) => `\`${v}\``).join(', ');
  return values.length > 8 ? `${shown} and ${values.length - 8} more` : shown;
};
const set = (values) => ({ op: 'set', values });
const isNumeric = (value) => value !== '' && Number.isFinite(Number(value));

function checkType(field, column, target, add) {
  const { kind } = target;
  if (kind === 'other') { add('unknown', `RepoKit can't compare answers with the type \`${column.type}\`. Check this one yourself.`); return false; }
  if (!field.types.length) { add('risk', 'The schema doesn\'t say what type this is, so any answer is allowed.', `Add a "type"${ANSWER_TYPES[kind] ? `, such as "${ANSWER_TYPES[kind]}"` : ''}.`, ANSWER_TYPES[kind] && set({ type: ANSWER_TYPES[kind] })); return false; }
  let fits = true;
  for (const type of field.types) {
    const wrong = () => { fits = false; add('problem', `The prompt returns ${RETURNS[type] || type}, but this column holds ${HOLDS[kind]}.`); };
    const nested = type === 'object' || type === 'array';
    if (kind === 'json') {
      if (type === 'string') add('risk', 'Plain text is not valid JSON, so your code has to encode it before saving.');
    } else if (kind === 'array') {
      if (type !== 'array') wrong();
    } else if (nested) {
      if (kind === 'text') add('risk', `The prompt returns ${RETURNS[type]}, but this column holds text. Your code has to turn it into text first.`);
      else wrong();
    } else if (kind === 'integer') {
      if (type === 'number') add('risk', 'The prompt can return decimals, but this column only holds whole numbers.', 'Use "type": "integer".', { op: 'type', from: 'number', to: 'integer' });
      else if (type === 'boolean' || (type === 'string' && !field.values?.every((v) => isNumeric(v) && Number.isInteger(Number(v))))) wrong();
    } else if (kind === 'number') {
      if (type === 'boolean' || (type === 'string' && !field.values?.every(isNumeric))) wrong();
    } else if (kind === 'boolean') {
      if (type !== 'boolean' && !(type === 'string' && field.values?.every((v) => BOOLEAN_WORDS.includes(String(v).toLowerCase())))) wrong();
    } else if (FORMATS[kind]) {
      if (type !== 'string' || field.values?.some((v) => !LOOKS_LIKE[kind].test(v))) wrong();
      else if (!FORMATS[kind].includes(field.format) && !field.values) {
        add('risk', `The prompt can return any text, but this column only takes ${HOLDS[kind]}.`, `Add "format": "${FORMATS[kind][0]}".`, set({ format: FORMATS[kind][0] }));
      }
    } else if (kind === 'enum' && type !== 'string') wrong();
  }
  return fits;
}

function checkValues(field, rules, add) {
  const accepted = rules.values.map(String);
  if (!field.values) {
    add('problem', `The prompt can return anything here, but this column only accepts ${listed(accepted)}.`, `Add "enum": ${JSON.stringify(rules.values)}.`, set({ enum: rules.values }));
    return;
  }
  const rejected = field.values.map(String).filter((v) => !accepted.includes(v));
  if (rejected.length) {
    const spelling = (v) => accepted.find((a) => a.toLowerCase() === v.toLowerCase());
    const respelled = rejected.map(spelling).filter(Boolean), isRespelled = respelled.length === rejected.length;
    add('problem', `The database rejects ${listed(rejected)}. It accepts ${listed(accepted)}.`,
      isRespelled ? `Spell ${respelled.length > 1 ? 'them' : 'it'} ${listed(respelled)}, as the table does.` : `Remove ${listed(rejected)} from "enum", or allow ${rejected.length > 1 ? 'them' : 'it'} in the table.`,
      // Taking every value out would leave the prompt no answer to give.
      (isRespelled || rejected.length < field.values.length) && { op: 'values', map: Object.fromEntries(rejected.map((v) => [v, isRespelled ? spelling(v) : null])) });
  }
  const unused = accepted.filter((v) => !field.values.map(String).includes(v) && !rejected.some((r) => r.toLowerCase() === v.toLowerCase()));
  if (unused.length) add('note', `The table also accepts ${listed(unused)}, which the prompt never returns.`);
}

function checkLength(field, rules, add) {
  const { minLength, maxLength } = rules;
  if (field.values) {
    const wrong = field.values.map(String).filter((v) => [...v].length > maxLength || [...v].length < minLength);
    if (wrong.length) add('problem', `${listed(wrong)} ${wrong.length > 1 ? 'do' : 'does'} not fit. This column takes ${minLength ? `${minLength} to ` : 'up to '}${maxLength === Infinity ? 'any number of' : maxLength} characters.`);
    return;
  }
  if (!field.types.includes('string')) {
    const digits = field.types.every((type) => type === 'integer') && field.min && field.max ? [field.min.value, field.max.value].map((n) => String(n).length) : null;
    const fits = field.types.every((type) => type === 'boolean') ? minLength <= 4 && maxLength >= 5 : digits && Math.max(...digits) <= maxLength && minLength <= (field.min.value < 0 ? 1 : digits[0]);
    if (!fits && (minLength > 1 || maxLength !== Infinity)) add('risk', `The prompt returns ${RETURNS[field.types[0]]}, which may not fit. This column holds ${minLength > 1 ? `${minLength} to ` : 'up to '}${maxLength === Infinity ? 'any number of' : maxLength} characters.`);
    return;
  }
  const longest = field.maxLength ?? FORMAT_LENGTH[field.format];
  if (longest === undefined && maxLength !== Infinity) add('risk', `The prompt sets no length limit, but this column holds ${maxLength} characters.`, `Add "maxLength": ${maxLength}.`, set({ maxLength }));
  else if (longest > maxLength) add('problem', `The prompt allows ${longest} characters, but this column holds ${maxLength}.`, field.maxLength === undefined ? '' : `Lower "maxLength" to ${maxLength}.`, field.maxLength !== undefined && set({ maxLength }));
  if (minLength > 0 && !FORMAT_LENGTH[field.format] && (field.minLength || 0) < minLength) {
    add('risk', minLength === 1 ? 'The prompt can return empty text, but this column needs some.' : `The prompt can return shorter text, but this column needs at least ${minLength} characters.`, `Add "minLength": ${minLength}.`, set({ minLength }));
  }
}

const beyond = (field, limit, side) => (field.value === limit.value ? limit.exclusive && !field.exclusive : side === 'max' ? field.value > limit.value : field.value < limit.value);

function checkRange(field, target, rules, add) {
  const typeLimit = Number.isFinite(target.limit) ? target.limit : null;
  // A type's own limit only counts as a missing limit when it is small enough for a normal answer to pass it.
  const tight = typeLimit !== null && (target.kind === 'number' || typeLimit === 32767);
  const typeMax = typeLimit === null ? null : { value: typeLimit, exclusive: typeLimit === 2 ** 63 };
  const typeMin = typeLimit === null ? null : { value: target.kind === 'number' ? -typeLimit : typeLimit === 2 ** 63 ? -typeLimit : -typeLimit - 1, exclusive: false };
  const max = tighter(rules.max, typeMax, 'max'), min = tighter(rules.min, typeMin, 'min');
  const numbers = field.values?.filter(isNumeric).map(Number);
  if (numbers) {
    const wrong = numbers.filter((n) => (max && beyond({ value: n }, max, 'max')) || (min && beyond({ value: n }, min, 'min')));
    if (wrong.length) add('problem', `The database rejects ${listed(wrong)}, which ${wrong.length > 1 ? 'are' : 'is'} outside this column's range.`);
    return;
  }
  const say = (limit, side) => (side === 'max' ? (limit.exclusive ? 'below' : 'up to') : limit.exclusive ? 'above' : 'from') + ` ${limit.value}`;
  const missing = [];
  for (const [side, limit, own] of [['min', min, field.min], ['max', max, field.max]]) {
    if (!limit) continue;
    const keyword = (limit.exclusive ? 'exclusiveM' : 'm') + (side === 'max' ? 'aximum' : 'inimum');
    if (!own) { if (rules[side] || (tight && side === 'max')) missing.push({ say: say(limit, side), fix: `"${keyword}": ${limit.value}`, keyword, value: limit.value }); }
    else if (beyond(own, limit, side)) add('problem', `The prompt allows ${side === 'max' ? 'up to' : 'as low as'} ${own.value}, but this column only accepts numbers ${say(limit, side)}.`, `Change it to "${keyword}": ${limit.value}.`, set({ [keyword]: limit.value }));
  }
  if (missing.length) add('risk', `The prompt sets no limit, but this column only accepts numbers ${missing.map((m) => m.say).join(' ')}.`, `Add ${missing.map((m) => m.fix).join(' and ')}.`, set(Object.fromEntries(missing.map((m) => [m.keyword, m.value]))));
  if (target.scale !== undefined && field.types.includes('number')) add('note', target.scale ? `The database rounds this to ${target.scale} decimal${target.scale > 1 ? 's' : ''}.` : 'The database rounds this to a whole number.');
}

function checkField(field, column, table, enums) {
  const found = [], add = (level, text, fix = '', patch = null) => found.push({ level, text, fix, patch: patch || null });
  const rules = columnRules(column, table, enums), target = columnKind(column.type, enums);
  if (column.generated === 'always') add('problem', 'The database fills this column itself and rejects a given value.');
  if (rules.notNull && field.nullable) add('problem', 'The prompt can return null, but this column needs a value.', 'Take "null" out of the schema.', { op: 'notNull' });
  if (rules.notNull && !field.required && column.defaultValue === null && !column.generated) add('risk', 'The prompt can leave this out, but this column needs a value.', `Add "${field.name}" to "required".`, { op: 'require' });
  const fits = checkType(field, column, target, add);
  if (fits && target.kind === 'array' && field.items) {
    const item = checkField({ name: field.name, required: true, ...field.items }, { name: column.name, type: target.item, nullable: true, defaultValue: null }, { columns: [], checks: [] }, enums);
    for (const entry of item) add(entry.level, `Each item: ${entry.text}`, entry.fix, entry.patch && { ...entry.patch, items: true });
  } else if (fits && rules.values) checkValues(field, rules, add);
  else if (fits) {
    if (target.kind === 'text' && !field.types.some((type) => type === 'object' || type === 'array')) checkLength(field, rules, add);
    if (target.kind === 'integer' || target.kind === 'number') checkRange(field, target, rules, add);
  }
  for (const rule of rules.unread) add('unknown', `RepoKit can't read this rule: \`${rule}\``);
  return found;
}

const plainName = (name) => name.toLowerCase().replace(/[^a-z\d]/g, '');

function matchColumn(field, table) {
  return table.columns.find((c) => c.name === field.name) || table.columns.find((c) => plainName(c.name) === plainName(field.name)) || null;
}

/** The table whose columns match the most fields. One shared name, such as `name`, is not enough. */
export function suggestTable(schemaText, tables = []) {
  const { fields } = readOutputFields(schemaText);
  let best = null, most = 0;
  for (const table of tables) {
    const count = fields.filter((field) => matchColumn(field, table)).length;
    if (count < Math.min(2, fields.length) || !count) continue;
    if (count > most || (count === most && table.columns.length < best.columns.length)) { best = table; most = count; }
  }
  return best;
}

const ORDER = ['problem', 'risk', 'unsaved', 'unknown', 'note'];

/**
 * Compares what a prompt may return with what a table accepts.
 * `chosen` maps a field to a column name, or to '' when it is not saved.
 */
export function checkPromptTable(schemaText, table, { enums = {}, chosen = {} } = {}) {
  const { fields, list, error } = readOutputFields(schemaText);
  if (error) return { error, rows: [], needed: [], counts: {} };
  const rows = fields.map((field) => {
    const picked = Object.hasOwn(chosen, field.name) ? table.columns.find((c) => c.name === chosen[field.name]) : matchColumn(field, table);
    return { field, column: picked || null };
  }).map(({ field, column }, index, every) => {
    const found = column ? checkField(field, column, table, enums) : [{ level: 'unsaved', text: 'No column is picked, so this answer is not saved.', fix: '' }];
    const twin = column && every.find((other, at) => at !== index && other.column === column);
    if (twin) found.push({ level: 'problem', text: `\`${twin.field.name}\` goes to this column too.`, fix: 'Pick a different column for one of them.' });
    found.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
    return { field: field.name, column: column?.name || '', type: column?.type || '', level: found.length && found[0].level !== 'note' ? found[0].level : 'ok', found };
  });
  const filled = new Set(rows.map((row) => row.column));
  const needed = table.columns.filter((c) => !filled.has(c.name) && !c.nullable && c.defaultValue === null && !c.generated).map((c) => c.name);
  const counts = Object.fromEntries(['problem', 'risk', 'unsaved'].map((level) => [level, rows.filter((row) => row.level === level).length]));
  return { rows, needed, counts, list };
}

/**
 * Makes every change that RepoKit can make by itself. One change can uncover the next, such as a length
 * limit once a type is known, so it checks again after each round.
 */
export function fixPromptTable(schemaText, table, options) {
  let text = schemaText;
  for (let round = 0; round < 5; round++) {
    const before = text;
    for (const row of checkPromptTable(text, table, options).rows) for (const { patch } of row.found) if (patch) text = fixSchema(text, row.field, patch);
    if (text === before) break;
  }
  return text;
}
