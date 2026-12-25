import { tableId, tokenize, writeTokens } from './sql.js';

// Reads CREATE, ALTER and DROP statements in order, the way a database applies them, and keeps the tables,
// columns, keys and indexes that are left at the end. Covers PostgreSQL, MySQL and SQLite.

const COLUMN_RULES = new Set(['not', 'null', 'default', 'primary', 'unique', 'references', 'check', 'constraint', 'generated', 'collate',
  'auto_increment', 'autoincrement', 'on', 'comment', 'as', 'identity', 'character', 'invisible', 'stored', 'virtual']);

function cursor(tokens) {
  let at = 0;
  const peek = (ahead = 0) => tokens[at + ahead];
  const is = (token, ...values) => Boolean(token) && token.type !== 'name' && token.type !== 'text' && values.includes(token.value);
  const take = (...values) => (is(peek(), ...values) ? tokens[at++] : null);
  const phrase = (...words) => words.every((word, i) => is(peek(i), word)) && Boolean(at += words.length);
  const ifExists = () => phrase('if', 'not', 'exists') || phrase('if', 'exists');
  function name() {
    const parts = [];
    do { if (peek()) parts.push(tokens[at++].value); } while (take('.'));
    return tableId(parts.map(String));
  }
  /** The parts between commas, inside brackets when there are any. */
  function list() {
    const items = [[]], open = take('(');
    for (let depth = 0; at < tokens.length; at++) {
      const token = peek();
      if (is(token, ')') && !depth && open) { at++; break; }
      if (is(token, '(')) depth++;
      else if (is(token, ')')) depth--;
      if (is(token, ',') && !depth) items.push([]);
      else items.at(-1).push(token);
    }
    return items.filter((item) => item.length);
  }
  return { peek, is, take, phrase, name, list, ifExists, next: () => tokens[at++], rest: () => tokens.slice(at) };
}

/** `lower(email)`, `data->>'kind'` or `created_at` for each part of an index. A length such as name(20) is dropped, and so is the order. */
function indexColumns(items) {
  const isOp = (token, value) => token?.type === 'op' && token.value === value;
  const closing = (item, open) => { let depth = 0; return item.findIndex((token, i) => i >= open && ((depth += isOp(token, '(') ? 1 : isOp(token, ')') ? -1 : 0), i > open && !depth)); };
  const partOf = (item) => {
    if (isOp(item[0], '(')) { const end = closing(item, 0), inner = item.slice(1, end); return end === item.length - 1 || !isOp(item[end + 1], '::') ? (isOp(inner[0], '(') && closing(inner, 0) === inner.length - 1 ? partOf(inner) : writeTokens(inner)) : writeTokens(item); }
    return isOp(item[1], '(') && item[2]?.type !== 'number' ? writeTokens(item.slice(0, closing(item, 1) + 1)) : String(item[0]?.value ?? '');
  };
  return items.map(partOf).filter(Boolean);
}

/** How many different values a column can hold, when the schema says so. */
function countValues(type, tokens, enums) {
  const base = String(type[0]?.value || '');
  if (/^bool/.test(base) || (base === 'tinyint' && type[2]?.value === 1)) return 2;
  if (base === 'enum') return type.filter((token) => token.type === 'text').length;
  const named = enums.get(type.filter((token) => token.type !== 'op').at(-1)?.value);
  if (named) return named;
  const check = tokens.findIndex((token) => token.type === 'word' && token.value === 'check');
  if (check < 0) return 0;
  const rule = tokens.slice(check);
  const limited = rule.some((token) => token.type === 'word' && ['in', 'any'].includes(token.value));
  return limited ? rule.filter((token) => token.type === 'text').length : 0;
}

export function applySql(tables, sql, { path, line = 1, isBlock = false }) {
  const starts = [0];
  for (let i = sql.indexOf('\n'); i >= 0; i = sql.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = (at) => { let n = 0; while (n < starts.length && starts[n] <= at) n++; return line + n - 1; };

  function readColumn(table, item) {
    const [first, ...rest] = item, name = String(first.value);
    const end = rest.findIndex((token) => token.type === 'word' && COLUMN_RULES.has(token.value));
    const type = end < 0 ? rest : rest.slice(0, end), rules = end < 0 ? [] : rest.slice(end);
    const has = (...words) => rules.some((token, i) => words.every((word, j) => rules[i + j]?.type === 'word' && rules[i + j].value === word));
    const here = lineAt(first.at);
    tables.addColumn(table, name, { type: type.map((token) => token.value).join('').slice(0, 40), values: countValues(type, rules, tables.enums), line: here });
    if (has('primary', 'key')) tables.addIndex(table, { columns: [name], primary: true, path, line: here });
    else if (has('unique')) tables.addIndex(table, { columns: [name], unique: true, path, line: here });
    const reference = rules.findIndex((token) => token.type === 'word' && token.value === 'references');
    if (reference >= 0) tables.addForeignKey(table, { columns: [name], to: cursor(rules.slice(reference + 1)).name(), cascade: has('on', 'delete', 'cascade') });
  }

  /** A line of CREATE TABLE, or what follows ADD in ALTER TABLE. */
  function readPart(table, item) {
    const read = cursor(item), here = lineAt(item[0].at);
    let name = '';
    if (read.take('constraint')) name = read.is(read.peek(), 'primary', 'unique', 'foreign', 'check') ? '' : String(read.next().value);
    if (read.phrase('primary', 'key')) {
      while (read.peek() && !read.is(read.peek(), '(')) read.next();
      tables.addIndex(table, { name, columns: indexColumns(read.list()), primary: true, path, line: here });
    } else if (read.phrase('foreign', 'key')) {
      if (!read.is(read.peek(), '(')) read.next();
      const columns = indexColumns(read.list());
      if (read.take('references')) {
        const to = read.name(), toColumns = read.is(read.peek(), '(') ? indexColumns(read.list()) : [];
        const rest = read.rest().map((token) => token.value).join(' ');
        tables.addForeignKey(table, { columns, to, toColumns, cascade: rest.includes('on delete cascade') });
      }
    } else if (read.is(read.peek(), 'unique') && read.take('unique')) {
      read.take('key', 'index');
      if (!read.is(read.peek(), '(')) name = String(read.next()?.value ?? '');
      tables.addIndex(table, { name, columns: indexColumns(read.list()), unique: true, path, line: here });
    } else if (read.is(read.peek(), 'check')) {
      const column = item.find((token, i) => i > 1 && (token.type === 'name' || token.type === 'word'));
      const values = item.filter((token) => token.type === 'text').length;
      if (column && table.columns.has(column.value) && values > 1 && item.some((token) => ['in', 'any'].includes(token.value))) table.columns.get(column.value).values = values;
    } else if (read.is(read.peek(), 'key', 'index', 'fulltext', 'spatial') && isIndexLine(item, read.is)) {
      const method = read.take('fulltext', 'spatial')?.value || '';
      read.take('key', 'index');
      if (!read.is(read.peek(), '(')) name = String(read.next()?.value ?? '');
      tables.addIndex(table, { name, columns: indexColumns(read.list()), method, path, line: here });
    } else if (!read.is(read.peek(), 'exclude', 'like', 'period')) readColumn(table, item);
  }

  /** MySQL writes `KEY by_name (name)`. A column can be called key too: `key varchar(255)`. */
  function isIndexLine(item, is) {
    const open = item.findIndex((token) => is(token, '('));
    return open > 0 && open <= 3 && item[open + 1]?.type !== 'number' && !(item[1]?.type === 'word' && /^(?:text|varchar|char|uuid|enum)$/.test(item[1].value));
  }

  /** SQLite searches words in a table of its own: `CREATE VIRTUAL TABLE posts_fts USING fts5(title, body)`. */
  function searchTable(read, at) {
    read.ifExists();
    const table = tables.define(read.name(), { path, line: lineAt(at), style: 'sql' });
    if (!read.take('using') || !read.next()) return;
    for (const item of read.list()) if (!item.some((token) => read.is(token, '='))) tables.addColumn(table, String(item[0].value), { line: lineAt(item[0].at) });
    tables.addIndex(table, { columns: ['rowid'], primary: true, path, line: lineAt(at) });
  }

  function createIndex(read, unique, at, kind = '') {
    read.phrase('concurrently');
    read.ifExists();
    const name = read.is(read.peek(), 'on') ? '' : read.name();
    if (!read.take('on')) return;
    read.take('only');
    const table = tables.tables.get(read.name()), method = read.take('using') ? String(read.next()?.value) : kind;
    if (!table) return;
    const columns = indexColumns(read.list()), rest = read.rest(), where = rest.findIndex((token) => token.value === 'where');
    tables.addIndex(table, { name, columns, unique, method: method === 'btree' ? '' : method, path, line: lineAt(at),
      where: where < 0 ? '' : rest.slice(where + 1).map((token) => (token.type === 'text' ? `'${token.value}'` : token.value)).join(' ') });
  }

  function alterTable(read) {
    read.ifExists();
    read.take('only');
    const id = read.name(), table = tables.tables.get(id);
    if (!table) return;
    for (const item of read.list()) {
      const action = cursor(item);
      if (action.take('add')) {
        const isColumn = action.take('column');
        action.ifExists();
        const rest = action.rest();
        if (rest[0]?.value === '(' && rest[0].type === 'op') for (const part of cursor(rest).list()) readPart(table, part);
        else if (rest.length) { if (isColumn) readColumn(table, rest); else readPart(table, rest); }
      } else if (action.take('drop')) {
        if (action.phrase('primary', 'key')) { table.indexes = table.indexes.filter((index) => !index.primary); continue; }
        const kind = action.take('constraint', 'index', 'key', 'column', 'foreign')?.value || 'column';
        if (kind === 'foreign') action.take('key');
        action.ifExists();
        const name = String(action.next()?.value ?? '');
        if (kind !== 'column') { dropIndex(name, table); continue; }
        table.columns.delete(name);
        table.indexes = table.indexes.filter((index) => !index.columns.includes(name));
        table.foreignKeys = table.foreignKeys.filter((key) => !key.columns.includes(name));
      } else if (action.take('rename')) {
        if (action.take('to')) { tables.rename(id, action.name()); continue; }
        action.take('column');
        const from = String(action.next()?.value), to = action.take('to') && String(action.next()?.value);
        if (!to || !table.columns.has(from)) continue;
        table.columns.set(to, { ...table.columns.get(from), name: to });
        table.columns.delete(from);
        for (const entry of [...table.indexes, ...table.foreignKeys]) entry.columns = entry.columns.map((column) => (column === from ? to : column));
      }
    }
  }

  /** PostgreSQL names the index of a UNIQUE column itself, as `users_email_key`. */
  function dropIndex(name, only) {
    for (const table of only ? [only] : tables.tables.values()) {
      table.indexes = table.indexes.filter((index) => (index.name || `${table.name}_${index.primary ? 'pkey' : `${index.columns.join('_')}_key`}`) !== name);
    }
  }

  let statement = [];
  for (const token of [...tokenize(sql), { type: 'op', value: ';' }]) {
    if (token.type !== 'op' || token.value !== ';') { statement.push(token); continue; }
    // Inside a block, the change comes after words such as BEGIN or IF NOT EXISTS (…) THEN.
    if (isBlock) statement = statement.slice(Math.max(0, statement.findIndex((item) => item.type === 'word' && ['create', 'alter', 'drop'].includes(item.value))));
    const read = cursor(statement), at = statement[0]?.at ?? 0;
    statement = [];
    if (read.take('create')) {
      while (read.take('or', 'replace', 'global', 'local', 'temporary', 'temp', 'unlogged'));
      const unique = Boolean(read.take('unique'));
      const kind = read.take('fulltext', 'spatial', 'clustered', 'nonclustered')?.value || '';
      if (read.take('index')) createIndex(read, unique, at, /^(?:fulltext|spatial)$/.test(kind) ? kind : '');
      else if (read.phrase('virtual', 'table')) searchTable(read, at);
      else if (read.take('table')) {
        read.ifExists();
        const id = read.name();
        if (!read.is(read.peek(), '(')) continue; // CREATE TABLE copy AS SELECT …
        const table = tables.define(id, { path, line: lineAt(at), style: 'sql' });
        for (const item of read.list()) readPart(table, item);
      } else if (read.take('type', 'domain')) {
        const name = read.name();
        if (read.phrase('as', 'enum')) tables.enums.set(name.split('.').at(-1), read.list().length);
      }
    } else if (read.take('do')) { // DO $$ BEGIN CREATE TYPE …; EXCEPTION …; END $$
      const block = read.rest().find((item) => item.type === 'text');
      if (block) applySql(tables, block.value, { path, line: lineAt(block.at), isBlock: true });
    } else if (read.phrase('alter', 'type')) {
      const name = read.name().split('.').at(-1);
      if (!read.phrase('add', 'value') || !tables.enums.has(name)) continue;
      tables.enums.set(name, tables.enums.get(name) + 1);
      for (const table of tables.tables.values()) for (const column of table.columns.values()) if (column.type.split('.').at(-1) === name && column.values) column.values++;
    } else if (read.phrase('alter', 'table')) alterTable(read);
    else if (read.phrase('drop', 'table')) { read.ifExists(); for (const item of read.list()) tables.tables.delete(cursor(item).name()); }
    else if (read.phrase('drop', 'index')) { read.phrase('concurrently'); read.ifExists(); for (const item of read.list()) dropIndex(cursor(item).name().split('.').at(-1)); }
  }
}
