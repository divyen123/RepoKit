import { columnRules } from '../columnRules.js';
import { parsePostgresSchema, sqlFromRepo } from '../pgSchemaParser.js';
import { literal, nameOf, parseSource, walk } from '../repository/sourceAnalysis.js';
import { textOf } from './files.js';

// What a project's data can hold: every column of its tables, and every limit its server checks.
// A field is { id, owner, name, kind, max, min, most, values, isRequired, isAuto, from, path, line }. `max` counts letters.

const KINDS = [[/^(?:var)?char|^character|^citext|^string|^uuid/i, 'text'], [/^text|^longtext|^mediumtext/i, 'long'], [/^bool/i, 'yesno'], [/^timestamp|^datetime/i, 'moment'], [/^date$/i, 'date'], [/^time/i, 'time'], [/^(?:small|big|medium|tiny)?(?:int|serial)|^numeric|^decimal|^real|^double|^float|^money/i, 'number']];
export const kindOfType = (type) => KINDS.find(([pattern]) => pattern.test(type))?.[1] || 'text';
const field = (owner, name, more) => ({ id: `${owner}.${name}`, owner, name, kind: 'text', max: null, min: null, most: null, values: null, isRequired: false, isAuto: false, from: 'database', ...more });

function fromSql(files) {
  const sql = sqlFromRepo(files);
  if (!sql) return [];
  const schema = parsePostgresSchema(sql);
  return schema.tables.flatMap((table) => table.columns.map((column) => {
    const rules = columnRules(column, table, schema.enums), kind = rules.values ? 'choice' : kindOfType(column.type);
    return field(table.name, column.name, {
      kind, max: Number.isFinite(rules.maxLength) ? rules.maxLength : null, min: rules.min?.value ?? null, most: rules.max?.value ?? null, values: rules.values,
      isRequired: rules.notNull && kind !== 'yesno', isAuto: /serial/i.test(column.type) || Boolean(column.isPrimaryKey ?? column.primaryKey ?? column.isPrimary) || /now\(\)|current_|gen_random|nextval/i.test(column.defaultValue ?? column.default ?? ''),
    });
  }));
}

/** `varchar('name', { length: 80 }).notNull()` as { root, args, calls }. */
function chainOf(node) {
  const calls = [];
  for (let at = node; at;) {
    if (at.type === 'CallExpression' && at.callee.type === 'MemberExpression') { calls.push(at.callee.property.name); at = at.callee.object; } else if (at.type === 'CallExpression') return { root: nameOf(at.callee) || '', args: at.arguments, calls };
    else return null;
  }
  return null;
}
const props = (node) => new Map((node?.type === 'ObjectExpression' ? node.properties : []).filter((item) => item.key).map((item) => [item.key.name ?? item.key.value, item.value]));

function fromDrizzle(text, path) {
  const list = [];
  walk(parseSource(text, path).program, (node) => {
    if (node.type !== 'CallExpression' || !/^\w*[tT]able$/.test(nameOf(node.callee) || '') || node.arguments[1]?.type !== 'ObjectExpression') return;
    const owner = literal(node.arguments[0]);
    if (!owner) return;
    for (const [prop, value] of props(node.arguments[1])) {
      const chain = chainOf(value);
      if (!chain) continue;
      const options = props(chain.args.find((arg) => arg.type === 'ObjectExpression')), values = options.get('enum')?.type === 'ArrayExpression' ? options.get('enum').elements.map(literal).filter(Boolean) : null;
      list.push(field(owner, literal(chain.args[0]) || prop, { prop, kind: values ? 'choice' : kindOfType(chain.root), values, max: options.get('length')?.value ?? null, isRequired: chain.calls.includes('notNull'), isAuto: /serial/i.test(chain.root) || chain.calls.some((name) => /^(?:primaryKey|defaultNow|defaultRandom)$/.test(name)), path, line: value.loc?.start.line }));
    }
  });
  return list;
}

function fromPrisma(text, path) {
  return [...text.matchAll(/^model\s+(\w+)\s*\{([^}]*)\}/gm)].flatMap(([, owner, body]) => [...body.matchAll(/^[ \t]*(\w+)[ \t]+(String|Int|BigInt|Float|Decimal|Boolean|DateTime)(\??)(.*)$/gm)].map(([, name, type, optional, rest]) => field(owner, name, {
    kind: { String: /@db\.(?:Text|LongText)/.test(rest) ? 'long' : 'text', Boolean: 'yesno', DateTime: /@db\.Date\b/.test(rest) ? 'date' : 'moment' }[type] || 'number',
    max: Number(rest.match(/@db\.(?:Var)?Char\((\d+)\)/)?.[1]) || null, isRequired: !optional, isAuto: /@id|@updatedAt|now\(\)/.test(rest), path,
  })));
}

// A name starts where a word starts and is not endless: generated files hold words of a hundred thousand letters.
const NAME = String.raw`(?<!\w)(\w{1,80})["']?\s*:\s*`;
const LIMITS = [new RegExp(String.raw`${NAME}z\s*\.\s*string\(\)[^,\n;]{0,300}?\.max\(\s*(\d+)`, 'g'), new RegExp(String.raw`${NAME}\{[^{}]{0,400}?\bmaxLength["']?\s*:\s*(\d+)`, 'g')];
/** Limits that the server checks: `name: z.string().max(120)` and `name: { type: 'string', maxLength: 120 }`. */
function fromServer(text, path) {
  const found = LIMITS.flatMap((pattern) => [...text.matchAll(pattern)]).sort((a, b) => a.index - b.index);
  if (!found.length) return [];
  const names = text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=/g), own = path.split('/').pop().replace(/\.\w+$/, '');
  let next = names.next().value, owner = own, line = 1, at = 0;
  return found.map(({ index, 1: name, 2: max }) => {
    while (next && next.index < index) { owner = next[1]; next = names.next().value; }
    for (; at < index; at += 1) if (text[at] === '\n') line += 1;
    return field(owner, name, { max: Number(max), from: 'server', path, line });
  });
}

/** Reads a whole project. Files without a table or a limit are not parsed. */
export function findFields(files) {
  const list = fromSql(files);
  for (const path of Object.keys(files || {})) {
    const text = textOf(files, path);
    if (/\.prisma$/i.test(path)) list.push(...fromPrisma(text, path));
    if (!/\.[cm]?[jt]sx?$/i.test(path) || /\.(?:test|spec)\./.test(path)) continue;
    if (/[tT]able\s*\(\s*['"`]/.test(text)) { try { list.push(...fromDrizzle(text, path)); } catch { /* not readable as code */ } }
    if (/\.max\(|maxLength/.test(text)) list.push(...fromServer(text, path));
  }
  // A table is often described twice, in the code and in the SQL made from it. The stricter limit counts.
  const byId = new Map();
  for (const item of list) {
    const old = byId.get(item.id);
    byId.set(item.id, old ? { ...old, ...item, max: Math.min(old.max ?? Infinity, item.max ?? Infinity) === Infinity ? null : Math.min(old.max ?? Infinity, item.max ?? Infinity), values: item.values || old.values, isAuto: old.isAuto || item.isAuto, min: item.min ?? old.min, most: item.most ?? old.most } : item);
  }
  return [...byId.values()];
}

/** The tables of a project, for a form: [{ name, fields }]. */
export const tablesOf = (fields) => [...Map.groupBy(fields.filter(({ from }) => from === 'database'), ({ owner }) => owner)].map(([name, list]) => ({ name, fields: list }));

const flat = (name) => name.replace(/[^a-z0-9]/gi, '').toLowerCase();
const single = (name) => flat(name).replace(/ies$/, 'y').replace(/(ss|us|is)$|s$/, '$1');
/** The column behind `room.name`: the owner has to fit too, because many tables have a name. */
export function fieldFor(fields, owner, name) {
  const named = fields.filter((item) => flat(item.name) === flat(name) || (item.prop && flat(item.prop) === flat(name)));
  return named.find((item) => owner && single(item.owner) === single(owner)) || null;
}
