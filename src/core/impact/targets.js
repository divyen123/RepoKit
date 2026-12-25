import { parsePostgresSchema } from '../pgSchemaParser.js';
import { camelCase, isDistinctive } from './names.js';
import { SQL } from './scan.js';
import { isRollbackFile, withoutRollbacks } from '../sqlText.js';

const PRISMA_READS = /^(?:find(?:Many|First|Unique)(?:OrThrow)?|create|update|upsert|delete)$/;
const PRISMA_CALLS = /^(?:find(?:Many|First|Unique)(?:OrThrow)?|create(?:Many)?|update(?:Many)?|upsert|delete(?:Many)?|aggregate|groupBy|count)$/;
const CONFIG_OWNER = /(?:config|cfg|conf|env|settings|options|opts)$/i;
const SQL_NAME = '"?[\\w$]+"?';
// A table can be followed by its alias, but in `FROM orders JOIN customers` the next word starts the next table.
const SQL_KEYWORD = 'where|set|on|left|right|inner|outer|full|cross|join|order|group|limit|offset|values|using|returning|union|select|having|add|drop|rename|alter|default|for|as|lateral|natural';
// `FOR UPDATE OF o` and `DO UPDATE SET` do not name a table.
const SQL_TABLE = new RegExp(`\\b(?:from|join|into|(?<!\\b(?:for|key|do|on)\\s+)update|table(?:\\s+if\\s+(?:not\\s+)?exists)?(?:\\s+only)?)\\s+(?:(${SQL_NAME})\\s*\\.\\s*)?(${SQL_NAME})(?:\\s+(?:as\\s+)?(?!(?:${SQL_KEYWORD})\\b)([a-z_]\\w*))?`, 'gi');

const snakeCase = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const plain = (name) => (name || '').replace(/"/g, '');
const lineAt = (text, index) => text.slice(0, Math.max(0, index)).split('\n').length;

export function mentions(unit, fields) {
  let first = null;
  for (const field of fields) {
    const line = unit.props.get(field) ?? unit.words.get(field);
    if (line !== undefined && (!first || line < first.line)) first = { field, line };
  }
  return first;
}

function sqlTables(path, text) {
  const content = withoutRollbacks(text);
  const found = parsePostgresSchema(content, { applyChanges: false }).tables.map((table) => {
    const start = content.search(new RegExp(`create\\s+[^;(]*?\\b"?${table.name}"?\\s*\\(`, 'i'));
    return { schema: table.schema, table: table.name, columns: table.columns.map((column) => {
      const offset = content.slice(start).search(new RegExp(`[(,\\n]\\s*"?${column.name}"?\\s`, 'i'));
      const lead = offset < 0 ? 0 : content.slice(start + offset).match(/^[(,\n]\s*/)[0].length;
      return { name: column.name, line: lineAt(content, start + Math.max(0, offset) + lead) };
    }) };
  });
  const dropped = [];
  for (const statement of content.matchAll(new RegExp(`\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(?:(${SQL_NAME})\\.)?(${SQL_NAME})([^;]*)`, 'gi'))) {
    const schema = plain(statement[1]) || 'public', table = plain(statement[2]), body = statement[3];
    const at = (match) => lineAt(content, statement.index + statement[0].length - body.length + match.index);
    const added = [...body.matchAll(new RegExp(`\\badd\\s+column\\s+(?:if\\s+not\\s+exists\\s+)?(${SQL_NAME})`, 'gi')),
      ...body.matchAll(new RegExp(`\\brename\\s+column\\s+${SQL_NAME}\\s+to\\s+(${SQL_NAME})`, 'gi'))];
    if (added.length) found.push({ schema, table, columns: added.map((m) => ({ name: plain(m[1]), line: at(m) })) });
    for (const m of body.matchAll(new RegExp(`\\b(?:drop\\s+column\\s+(?:if\\s+exists\\s+)?|rename\\s+column\\s+)(${SQL_NAME})`, 'gi'))) dropped.push({ schema, table, name: plain(m[1]) });
  }
  return { path, found, dropped };
}

function prismaTables(path, content) {
  const models = [...content.matchAll(/^[ \t]*model\s+(\w+)\s*\{([\s\S]*?)^[ \t]*\}/gm)];
  const names = new Set(models.map((m) => m[1]));
  return models.map((m) => {
    const start = lineAt(content, m.index), columns = [];
    m[2].split('\n').forEach((text, index) => {
      const field = text.match(/^\s*(\w+)\s+(\w+)(\[\])?/);
      if (!field || names.has(field[2])) return;
      columns.push({ prop: field[1], name: text.match(/@map\("([^"]+)"\)/)?.[1] || field[1], line: start + index });
    });
    return { schema: 'public', table: m[2].match(/@@map\("([^"]+)"\)/)?.[1] || m[1], path, columns,
      model: m[1], delegate: m[1][0].toLowerCase() + m[1].slice(1) };
  });
}

/** Joins SQL files, Drizzle tables and Prisma models that describe the same table. */
export function collectTables(scanned, contents) {
  const tables = new Map();
  function tableFor({ schema = 'public', table }) {
    const id = schema === 'public' ? table : `${schema}.${table}`;
    const found = tables.get(id) || { id, name: table, columns: new Map(), units: [], delegates: new Set(), models: new Set() };
    tables.set(id, found);
    return found;
  }
  function addColumn(table, { name, prop, line }, path) {
    const key = [name, snakeCase(name)].find((n) => table.columns.has(n)) || name;
    const column = table.columns.get(key) || { name: key, props: new Set(), definitions: [] };
    if (prop) column.props.add(prop);
    column.definitions.push({ path, line });
    table.columns.set(key, column);
  }
  for (const path of [...scanned.keys()].filter((p) => /\.sql$/i.test(p) && !isRollbackFile(p)).sort()) {
    const { found, dropped } = sqlTables(path, contents.get(path));
    for (const entry of found) for (const column of entry.columns) addColumn(tableFor(entry), column, path);
    for (const entry of dropped) tableFor(entry).columns.delete(entry.name);
  }
  for (const [path, facts] of scanned) {
    for (const entry of facts.tables) {
      const table = tableFor(entry);
      table.units.push(entry.unit);
      for (const column of entry.columns) addColumn(table, column, path);
    }
    if (!/\.prisma$/i.test(path)) continue;
    for (const entry of prismaTables(path, contents.get(path))) {
      const table = tableFor(entry);
      table.delegates.add(entry.delegate); table.models.add(entry.model);
      for (const column of entry.columns) addColumn(table, column, path);
    }
  }
  for (const [id, table] of tables) if (!table.columns.size) tables.delete(id);
  return tables;
}

/**
 * Which columns a query names. Aliases decide who owns a column that several tables share. Quoted text,
 * parameters such as `:name`, and names the query gives its own output (`full_name AS name`) are not columns.
 * `at` is where the query names the column.
 */
export function readQuery(source, tablesByName) {
  const text = source.replace(/'(?:[^']|'')*'/g, (quoted) => quoted.replace(/[^\n]/g, ' '));
  const aliases = new Map(), used = new Map(), uses = [];
  const outputs = new Set([...text.matchAll(/(?<!\bcast\s*\([^()]*)\bas\s+"?([\w$]+)/gi)].map((m) => m[1].toLowerCase()));
  const sorting = text.search(/\b(?:order|group)\s+by\b(?![\s\S]*\bselect\b)/i), nested = (text.match(/\bselect\b/gi) || []).length > 1;
  for (const [, schema, rawName, rawAlias] of text.matchAll(SQL_TABLE)) {
    const name = plain(rawName).toLowerCase(), candidates = tablesByName.get(name) || [];
    const table = candidates.find((t) => t.id.toLowerCase() === `${plain(schema)}.${name}`.toLowerCase()) || candidates[0];
    aliases.set(name, table || null);
    if (rawAlias) aliases.set(rawAlias.toLowerCase(), table || null);
    if (table) used.set(table.id, table);
  }
  for (const table of used.values()) {
    for (const column of table.columns.values()) {
      let confidence = null, at = 0;
      for (const match of text.matchAll(new RegExp(`(?:(\\w+)"?\\s*\\.\\s*)?(?<![\\w$:@])"?${column.name.replace(/\$/g, '\\$')}"?(?![\\w$])`, 'gi'))) {
        const owner = match[1]?.toLowerCase();
        if (owner && aliases.has(owner)) { if (aliases.get(owner) === table) { confidence = 'high'; at = match.index; break; } continue; }
        const output = outputs.has(column.name.toLowerCase());
        if (output && (/\bas\s+$/i.test(text.slice(0, match.index)) || (sorting >= 0 && match.index > sorting))) continue;
        const shared = [...used.values()].some((other) => other !== table && other.columns.has(column.name));
        // In a nested query, a bare name can also mean what the inner query called its output.
        if (confidence !== 'high') { at = confidence ? at : match.index; confidence = shared || (output && nested) ? 'medium' : 'high'; }
      }
      if (confidence) uses.push({ table, column, confidence, at });
    }
    if (/\bselect\s+(?:distinct\s+)?(?:\w+\.)?\*|\breturning\s+\*/i.test(text)) uses.push({ table, whole: true });
  }
  return uses;
}

/**
 * Fills in the texts that a query takes from other files. Each piece knows the unit it is written in, and `asked`,
 * the line of the query that asks for it.
 */
function fillIn(unit, pieces, textFrom, asked = 0, above = []) {
  return pieces.flatMap((piece) => {
    const source = piece.name ? textFrom(unit, piece.name) : null, line = asked || piece.line;
    return source?.pieces && !above.includes(source) ? fillIn(source, source.pieces, textFrom, line, [...above, source]) : [{ ...piece, unit, asked: line }];
  });
}

/** The unit and line that hold a place in a text made of pieces. */
function placeIn(pieces, at) {
  let start = 0;
  for (const { text, line, ...piece } of pieces) {
    if (at < start + text.length) return { ...piece, line: line + text.slice(0, at - start).split('\n').length - 1 };
    start += text.length;
  }
  return pieces.at(-1);
}

/** Every unit that names a column, or that reads whole rows of its table. `textFrom` finds a text that a file imports. */
export function columnUses(tables, { units, tableUsers, facts, textFrom }) {
  const byName = new Map();
  for (const table of tables.values()) byName.set(table.name.toLowerCase(), [...(byName.get(table.name.toLowerCase()) || []), table]);
  const uses = new Map([...tables.values()].flatMap((t) => [...t.columns.values()]).map((column) => [column, []]));
  function add(column, unit, line, text, more = {}) {
    const known = uses.get(column).find((u) => u.unit === unit);
    if (!known) uses.get(column).push({ unit, line, text, confidence: 'high', ...more });
    else if (known.whole && !more.whole) Object.assign(known, { line, text, confidence: 'high', whole: false, ...more });
  }
  function addOrm(table, unit, names, wholeLine, stop) {
    const others = (tableUsers.byUnit.get(unit) || []).filter((other) => other !== table);
    for (const column of table.columns.values()) {
      const props = [...new Set([...column.props, ...(column.props.size ? [] : [column.name, camelCase(column.name)])])];
      const pair = names.flatMap((name) => props.map((prop) => `${name}.${prop}`)).find((p) => unit.pairs.has(p));
      const field = mentions(unit, props);
      if (pair) add(column, unit, unit.pairs.get(pair), `uses ${pair}`, { stop });
      else if (field) {
        const shared = others.some((other) => [...other.columns.values()].some((c) => c.props.has(field.field)));
        add(column, unit, field.line, `uses ${field.field} with ${names[0]}`, { stop, confidence: shared ? 'medium' : 'high' });
      } else if (wholeLine) add(column, unit, wholeLine, `reads whole rows of ${table.name}`, { stop, whole: true, confidence: 'medium' });
    }
  }
  for (const table of tables.values()) {
    for (const [unit, { names, whole, stop }] of tableUsers.forTable(table)) addOrm(table, unit, [...names], whole, stop);
  }
  for (const unit of units) {
    for (const { pieces: written, line } of unit.sql) {
      const pieces = fillIn(unit, written, textFrom), text = pieces.map((piece) => piece.text).join('');
      if (!SQL.test(`${text} `)) continue;
      for (const use of readQuery(text, byName)) {
        // A CREATE TABLE held in a string describes the column; code importing that string does not read it.
        const stop = /\b(?:create|alter)\s+table\b/i.test(text);
        if (use.column) {
          const place = placeIn(pieces, use.at), isShared = place.unit !== unit, name = `${use.table.name}.${use.column.name}`, confidence = stop ? 'medium' : use.confidence;
          add(use.column, unit, isShared ? place.asked : place.line, `names ${name} in SQL`, { stop, confidence });
          // Queries on other tables can share the same text, so only the query itself is followed to its screens.
          if (isShared) add(use.column, place.unit, place.line, `names ${name} for a query`, { stop: true, confidence });
        }
        else for (const column of use.table.columns.values()) add(column, unit, line, `reads whole rows of ${use.table.name}`, { whole: true, confidence: 'medium' });
      }
    }
    for (const [name, line] of unit.tables) {
      for (const table of byName.get(name.toLowerCase()) || []) {
        const star = unit.words.has('*');
        for (const column of table.columns.values()) {
          const field = mentions(unit, [column.name, ...column.props]);
          if (field) add(column, unit, field.line, `uses ${field.field} from ${table.name}`, { confidence: isDistinctive(column.name) ? 'high' : 'medium' });
          else if (star) add(column, unit, line, `reads whole rows of ${table.name}`, { whole: true, confidence: 'medium' });
        }
      }
    }
    for (const pair of unit.pairs.keys()) {
      const [owner, call] = pair.split('.');
      if (!PRISMA_CALLS.test(call)) continue;
      for (const table of tables.values()) {
        if (!table.delegates.has(owner) || !unit.props.has(owner)) continue;
        addOrm(table, unit, [owner], PRISMA_READS.test(call) ? unit.pairs.get(pair) : 0, false);
      }
    }
  }
  for (const { source, units: [unit], path } of facts) {
    if (!source || source === 'env') continue;
    for (const table of tables.values()) {
      if (!unit.words.has(table.name)) continue;
      for (const column of table.columns.values()) {
        if (!unit.words.has(column.name) || column.definitions.some((d) => d.path === path)) continue;
        if (source === 'docs' && !isDistinctive(column.name)) continue;
        add(column, unit, unit.words.get(column.name), `mentions ${column.name}`, { stop: true, confidence: source === 'docs' || !isDistinctive(column.name) ? 'low' : 'medium' });
      }
    }
  }
  return uses;
}

/** Every env key: where it is set, which code reads it, and which code reads it through a config object. */
export function collectEnvKeys({ units, facts }) {
  const keys = new Map(), pairs = new Map();
  const entryFor = (key) => {
    if (!keys.has(key)) keys.set(key, { key, definitions: [], uses: [], aliases: new Set() });
    return keys.get(key);
  };
  for (const { source, units: [unit], path } of facts) {
    if (source === 'env') for (const [key, line] of unit.words) entryFor(key).definitions.push({ path, line });
  }
  for (const unit of units) {
    if (!unit.test) for (const [key, { aliases }] of unit.env) for (const alias of ['', ...aliases]) entryFor(key).aliases.add(alias);
    for (const [pair, line] of unit.pairs) {
      const [owner, name] = pair.split('.');
      if (CONFIG_OWNER.test(owner)) pairs.set(name, [...(pairs.get(name) || []), { unit, line, pair }]);
    }
  }
  for (const entry of keys.values()) {
    const { key, uses } = entry, found = new Set();
    const add = (unit, line, text, more) => { if (!found.has(unit)) { found.add(unit); uses.push({ unit, line, text, confidence: 'high', ...more }); } };
    const specific = key.includes('_');
    for (const unit of units) {
      if (unit.kind === 'text') continue;
      if (unit.env.has(key)) add(unit, unit.env.get(key).line, `reads ${key}`);
      else if (specific && unit.props.has(key)) add(unit, unit.props.get(key), `names ${key}`);
      else if (specific && unit.words.has(key)) add(unit, unit.words.get(key), `names ${key} as text`, { confidence: 'medium' });
    }
    for (const { unit, line, pair } of pairs.get(key) || []) add(unit, line, `reads ${pair}`);
    entry.aliases.delete('');
    for (const alias of entry.aliases) {
      for (const { unit, line, pair } of pairs.get(alias) || []) {
        add(unit, line, `reads ${pair}, which is set from ${key}`, { confidence: isDistinctive(alias) ? 'high' : 'medium' });
      }
    }
    // A key inside a sentence, such as an error message, is worth reviewing but nothing depends on it.
    for (const unit of specific ? units : []) {
      if (unit.messages.has(key)) add(unit, unit.messages.get(key), `mentions ${key} in text`, { stop: true, confidence: 'low' });
    }
    for (const { source, units: [unit] } of facts) {
      if (!specific || !source || source === 'env' || !unit.words.has(key)) continue;
      add(unit, unit.words.get(key), `mentions ${key}`, { stop: true, confidence: source === 'docs' ? 'low' : 'medium' });
    }
  }
  return keys;
}
