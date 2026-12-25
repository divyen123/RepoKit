import { columnPattern, findMatchingParen, mentionsColumn, splitQualifiedName, splitStatements, splitTopLevelCommas, typeName, unquoteIdent } from './sqlText.js';

export const NAME = '(?:"(?:[^"]|"")+"|[\\w$]+)';
export const TABLE_NAME = `${NAME}(?:\\.${NAME})?`;
const CHECK_START = new RegExp(`(?:\\bCONSTRAINT\\s+(${NAME})\\s+)?\\bCHECK\\s*\\(`, 'i');
const FOREIGN_KEY = new RegExp(`(?:CONSTRAINT\\s+(${NAME})\\s+)?FOREIGN\\s+KEY\\s*\\(([^)]+)\\)\\s*REFERENCES\\s+(${TABLE_NAME})(?:\\s*\\(([^)]+)\\))?`, 'i');
const COLUMN_WORDS = 'PRIMARY|NOT|NULL|UNIQUE|DEFAULT|REFERENCES|CHECK|CONSTRAINT|GENERATED|COLLATE';
const COLUMN_TYPE = new RegExp(`^([a-zA-Z][\\w\\s]*?(?:\\([^)]*\\))?(?:\\[\\])?)(?=\\s+(?:${COLUMN_WORDS})\\b|$)`, 'i');
const NAMED_TYPE = new RegExp(`^(?:${NAME}\\.)?${NAME}(?:\\s*\\([^)]*\\))?(?:\\[\\d*\\])*`);

/** Lifts CHECK rules out of a definition, so words inside them are not read as column settings. */
export function takeChecks(definition) {
  const checks = [];
  let text = definition;
  for (let match = text.match(CHECK_START); match; match = text.match(CHECK_START)) {
    const open = match.index + match[0].length - 1;
    const close = findMatchingParen(text, open);
    if (close === -1) break;
    checks.push({ name: match[1] ? unquoteIdent(match[1]) : '', expression: text.slice(open + 1, close).trim() });
    text = `${text.slice(0, match.index)} ${text.slice(close + 1)}`;
  }
  return { text: text.trim(), checks };
}

/** Unnamed rules get the name PostgreSQL would give them, which a later DROP CONSTRAINT uses. */
export function nameChecks(table) {
  for (const check of table.checks) {
    if (check.name) continue;
    const used = table.columns.filter((c) => mentionsColumn(check.expression, c.name));
    const base = used.length === 1 ? `${table.name}_${used[0].name}_check` : `${table.name}_check`;
    let name = base;
    for (let n = 1; table.checks.some((c) => c.name === name); n += 1) name = `${base}${n}`;
    check.name = name;
  }
}

export function readForeignKey(entry, table) {
  const match = entry.match(FOREIGN_KEY);
  if (!match) return [];
  const target = splitQualifiedName(match[3]);
  const targetId = `${target.schema}.${target.name}`;
  const toCols = match[4] ? match[4].split(',').map(unquoteIdent) : ['id'];
  return match[2].split(',').map(unquoteIdent).map((column, index) => ({
    id: `${table.id}.${column}->${targetId}.${toCols[index] || toCols[0]}`,
    name: match[1] ? unquoteIdent(match[1]) : `fk_${table.name}_${column}`,
    fromTable: table.id,
    fromColumn: column,
    toTable: targetId,
    toColumn: toCols[index] || toCols[0] || 'id',
  }));
}

function readType(text) {
  if (/^(?:"|[\w$]+\.)/.test(text)) return typeName(text.match(NAMED_TYPE)?.[0]);
  return (text.match(COLUMN_TYPE)?.[1] || text.split(/\s+/)[0] || 'text').trim().toLowerCase();
}

/** Adds one column definition to a table, with its inline CHECK rules and reference. */
export function readColumn(entry, table, relations) {
  const match = entry.match(new RegExp(`^(${NAME})\\s+([\\s\\S]+)$`));
  if (!match) return;
  const name = unquoteIdent(match[1]);
  const { text, checks } = takeChecks(match[2].trim());
  const type = readType(text);
  const primaryKey = /\bPRIMARY\s+KEY\b/i.test(text);
  const defaultMatch = text.match(/\bDEFAULT\s+(.+?)(?=\s+(?:PRIMARY|NOT|NULL|UNIQUE|REFERENCES|CONSTRAINT)\b|$)/i);
  const reference = text.match(new RegExp(`\\bREFERENCES\\s+(${TABLE_NAME})(?:\\s*\\(([^)]+)\\))?`, 'i'));
  if (reference) {
    const target = splitQualifiedName(reference[1]);
    const toColumn = reference[2] ? unquoteIdent(reference[2].split(',')[0]) : 'id';
    const toTable = `${target.schema}.${target.name}`;
    relations.push({ id: `${table.id}.${name}->${toTable}.${toColumn}`, name: `fk_${table.name}_${name}`, fromTable: table.id, fromColumn: name, toTable, toColumn });
  }
  table.checks.push(...checks);
  table.columns.push({
    name,
    type,
    primaryKey,
    foreignKey: Boolean(reference),
    nullable: !primaryKey && !/\bNOT\s+NULL\b|\bAS\s+IDENTITY\b/i.test(text) && !/^(?:small|big)?serial/.test(type),
    unique: /\bUNIQUE\b/i.test(text),
    defaultValue: defaultMatch ? defaultMatch[1].trim() : null,
    generated: /\bGENERATED\s+ALWAYS\b/i.test(text) ? 'always' : /\bGENERATED\s+BY\s+DEFAULT\b/i.test(text) || /^(?:small|big)?serial/.test(type) ? 'default' : '',
    comment: '',
  });
}

function alterColumn(column, action) {
  const type = action.match(/^(?:SET\s+DATA\s+)?TYPE\s+([\s\S]+)$/i);
  if (type) column.type = readType(type[1].replace(/\s+(?:USING|COLLATE)\b[\s\S]*$/i, '').trim());
  else if (/^SET\s+NOT\s+NULL/i.test(action)) column.nullable = false;
  else if (/^DROP\s+NOT\s+NULL/i.test(action)) column.nullable = true;
  else if (/^SET\s+DEFAULT\s/i.test(action)) column.defaultValue = action.replace(/^SET\s+DEFAULT\s+/i, '');
  else if (/^DROP\s+DEFAULT/i.test(action)) column.defaultValue = null;
  else if (/^ADD\s+GENERATED/i.test(action)) column.generated = /ALWAYS/i.test(action) ? 'always' : 'default';
  else if (/^DROP\s+(?:IDENTITY|EXPRESSION)/i.test(action)) column.generated = '';
}

/** Gives a table another name or schema, and moves its foreign keys along. */
function moveTable(table, next, { tableMap, relations }) {
  const from = table.id;
  tableMap.delete(from);
  Object.assign(table, next);
  table.id = `${table.schema}.${table.name}`;
  tableMap.set(table.id, table);
  for (const r of relations) {
    if (r.fromTable === from) r.fromTable = table.id;
    if (r.toTable === from) r.toTable = table.id;
  }
}

function alterTable(table, action, context) {
  const { relations } = context;
  const first = (pattern) => action.match(new RegExp(pattern.replaceAll('<name>', `(${NAME})`), 'i'));
  const columnNamed = (raw) => table.columns.find((c) => c.name === unquoteIdent(raw));
  const wanted = (raw) => columnNamed(raw) || context.missing?.({ table: table.id, column: unquoteIdent(raw), optional: /^\w+\s+(?:COLUMN\s+)?IF\s+EXISTS\b/i.test(action) });
  const dropLinks = (drop) => relations.splice(0, relations.length, ...relations.filter((r) => !(r.fromTable === table.id && drop(r))));
  let match;
  if (first('^ADD\\s+(?:CONSTRAINT\\s+<name>\\s+)?(?:PRIMARY\\s+KEY|UNIQUE|FOREIGN\\s+KEY|EXCLUDE|CHECK)\\b')) {
    relations.push(...readForeignKey(action, table));
    table.checks.push(...takeChecks(action).checks);
    const primary = action.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i);
    for (const raw of primary?.[1].split(',') || []) {
      const column = columnNamed(raw);
      if (column) Object.assign(column, { primaryKey: true, nullable: false });
    }
    nameChecks(table);
  } else if ((match = action.match(/^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i))) {
    const raw = match[1].match(new RegExp(`^${NAME}`))?.[0];
    if (!columnNamed(raw)) readColumn(match[1], table, relations);
    else if (!/^ADD\s+(?:COLUMN\s+)?IF\s+NOT\s+EXISTS\b/i.test(action)) context.taken?.({ table: table.id, column: unquoteIdent(raw) });
    nameChecks(table);
  } else if ((match = first('^DROP\\s+CONSTRAINT\\s+(?:IF\\s+EXISTS\\s+)?<name>'))) {
    const name = unquoteIdent(match[1]);
    table.checks = table.checks.filter((c) => c.name !== name);
    dropLinks((r) => r.name === name || `${table.name}_${r.fromColumn}_fkey` === name);
  } else if ((match = first('^DROP\\s+(?:COLUMN\\s+)?(?:IF\\s+EXISTS\\s+)?<name>'))) {
    if (!wanted(match[1])) return;
    const name = unquoteIdent(match[1]);
    table.columns = table.columns.filter((c) => c.name !== name);
    table.checks = table.checks.filter((c) => !mentionsColumn(c.expression, name));
    dropLinks((r) => r.fromColumn === name);
  } else if ((match = first('^RENAME\\s+TO\\s+<name>'))) {
    moveTable(table, { name: unquoteIdent(match[1]) }, context);
  } else if ((match = first('^SET\\s+SCHEMA\\s+<name>'))) {
    moveTable(table, { schema: unquoteIdent(match[1]) }, context);
  } else if ((match = first('^RENAME\\s+(?:COLUMN\\s+)?<name>\\s+TO\\s+<name>'))) {
    const column = wanted(match[1]);
    if (!column) return;
    const from = column.name;
    column.name = unquoteIdent(match[2]);
    for (const check of table.checks) {
      // Quoted text is matched first and kept, so only the column itself is renamed.
      check.expression = check.expression.replace(new RegExp(`'(?:[^']|'')*'|${columnPattern(from).source}`, 'gi'), (found) => (found[0] === "'" ? found : match[2]));
    }
    for (const r of relations) {
      if (r.fromTable === table.id && r.fromColumn === from) r.fromColumn = column.name;
      if (r.toTable === table.id && r.toColumn === from) r.toColumn = column.name;
    }
  } else if ((match = first('^ALTER\\s+(?:COLUMN\\s+)?<name>\\s+([\\s\\S]+)$'))) {
    const column = wanted(match[1]);
    if (column) alterColumn(column, match[2].trim());
  }
}

const literals = (text) => [...text.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));

function changeType(rest, { tableMap, enums }) {
  const [raw] = rest.match(new RegExp(`^${NAME}(?:\\.${NAME})?`)) || [];
  if (!raw) return;
  const name = typeName(raw), action = rest.slice(raw.length).trim(), values = enums[name];
  if (/^AS\s+ENUM\s*\(/i.test(action)) enums[name] = literals(action);
  if (!values) return;
  const [value, other] = literals(action);
  if (/^ADD\s+VALUE\b/i.test(action) && !values.includes(value)) {
    const at = /\bBEFORE\s+'/i.test(action) ? values.indexOf(other) : /\bAFTER\s+'/i.test(action) ? values.indexOf(other) + 1 : values.length;
    values.splice(at < 0 ? values.length : at, 0, value);
  } else if (/^RENAME\s+VALUE\b/i.test(action)) {
    enums[name] = values.map((v) => (v === value ? other : v));
  } else if (/^RENAME\s+TO\b/i.test(action)) {
    const next = typeName(name.replace(/[^.]+$/, '') + action.replace(/^RENAME\s+TO\s+/i, ''));
    delete enums[name];
    enums[next] = values;
    for (const table of tableMap.values()) {
      for (const column of table.columns) if (column.type.replace(/(?:\[\])+$/, '') === name) column.type = column.type.replace(name, () => next);
    }
  }
}

const CHANGE = /(?:^|\b(?:BEGIN|THEN)\s+)(CREATE\s+TYPE|ALTER\s+TYPE|ALTER\s+TABLE|DROP\s+TABLE)\s+([\s\S]+)$/i;

/**
 * Applies migrations in order, so a table looks the way it does after the last one. `context.missing` is
 * asked for a table or column the script never made, and `context.taken` hears about one that is made twice.
 */
export function applySchemaChanges(sql, context) {
  const { tableMap, createdAt } = context;
  for (const { text, at } of splitStatements(sql)) {
    const [, command, rest] = text.match(CHANGE) || [];
    if (!command) continue;
    if (/TYPE$/i.test(command)) { changeType(rest, context); continue; }
    const [, optional, list] = rest.match(/^(IF\s+EXISTS\s+)?(?:ONLY\s+)?([\s\S]+)$/i);
    // DROP TABLE takes several names at once.
    for (const part of /^DROP/i.test(command) ? splitTopLevelCommas(list) : [list]) {
      const [, raw, actions] = part.match(new RegExp(`^(${TABLE_NAME})\\s*\\*?([\\s\\S]*)$`)) || [];
      if (!raw) continue;
      const { schema, name } = splitQualifiedName(raw), id = `${schema}.${name}`;
      const table = tableMap.get(id) || context.missing?.({ table: id, optional: Boolean(optional) });
      // A later CREATE TABLE already describes the result.
      if (!table || createdAt.get(id) > at) continue;
      if (/^DROP/i.test(command)) tableMap.delete(id);
      else for (const action of splitTopLevelCommas(actions)) alterTable(table, action, context);
    }
  }
}
