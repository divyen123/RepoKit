import { MAX_FILE_BYTES } from '../ignoreRules.js';
import { splitQualifiedName, splitStatements, splitTopLevelCommas, stripSqlComments, unquoteIdent, withoutRollbacks } from '../sqlText.js';

const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
const tableName = (table) => quote(table.schema) + '.' + quote(table.name);
const integer = { smallint: 16, int2: 16, int: 32, integer: 32, int4: 32, bigint: 64, int8: 64 };
const supported = /^(?:smallint|int[248]?|integer|bigint|boolean|bool|date|uuid|numeric|decimal|real|double precision)$/;
const label = (table) => table.schema === 'public' ? table.name : table.id;

function explicitKeys(sql) {
  const keys = [];
  for (const { text } of splitStatements(stripSqlComments(withoutRollbacks(sql)))) {
    const unique = /^\s*CREATE\s+UNIQUE\s+INDEX\s+(?:CONCURRENTLY\s+)?(?:IF NOT EXISTS\s+)?\S+\s+ON\s+(\S+?)\s*\(([^()]+)\)\s*;?\s*$/i.exec(text);
    const alter = /^\s*ALTER TABLE\s+(?:ONLY\s+)?(\S+)\s+([\s\S]*)/i.exec(text);
    if (!unique && !alter) continue;
    const { schema, name } = splitQualifiedName((unique || alter)[1]);
    const lists = unique ? [unique[2]] : splitTopLevelCommas(alter[2]).map((part) =>
      /^\s*ADD\s+(?:CONSTRAINT\s+\S+\s+)?(?:UNIQUE|PRIMARY KEY)\s*\(([^()]+)\)/i.exec(part)?.[1]);
    for (const list of lists) if (list) keys.push({ id: schema + '.' + name, names: splitTopLevelCommas(list).map(unquoteIdent) });
  }
  return keys;
}

// Keep the original identifiers for pre-migration queries, even when a column or table was renamed.
export function dataChecks(film, index) {
  const scene = film.scenes[index], before = film.frames[scene.first - 1], after = film.frames[scene.last];
  const rules = [], notes = new Set(), keys = explicitKeys(scene.sql || '');
  const initial = new Map(before.tables.map((table) => [table.uid, table]));
  for (const table of after.tables) {
    const old = initial.get(table.uid);
    if (!old) continue;
    const source = (column) => old.columns.find((c) => c.uid === column?.uid);
    const add = (kind, columns, extra = {}) => {
      const names = columns.map((c) => c.name);
      rules.push({ kind, table: old.id, names, ...extra });
    };
    for (const col of table.columns) {
      const prev = source(col);
      if (!prev) {
        if (!col.nullable && col.defaultValue == null && !col.generated) add('Needs backfill', [col]);
        continue;
      }
      if (prev.nullable && !col.nullable) add('Required', [prev]);
      if (prev.type !== col.type) {
        const type = col.type.toLowerCase().trim();
        const length = /^(?:varchar|character varying|char|character)\s*\(\s*(\d+)\s*\)$/.exec(type);
        if (length) add('Too long', [prev], { limit: Number(length[1]) });
        else if (supported.test(type)) add('Conversion', [prev], { type });
        else notes.add('Review the type change to ' + col.type + ' on ' + table.name + '.' + col.name + ' manually.');
      }
      if (col.unique && !prev.unique) add('Duplicate', [prev]);
    }
    for (const key of keys.filter(({ id }) => id === table.id || id === old.id)) {
      const columns = key.names.map((name) => source(table.columns.find((c) => c.name === name)) || old.columns.find((c) => c.name === name));
      if (columns.every(Boolean)) add('Duplicate', columns);
      else notes.add('Review the unique key on ' + table.name + ' after backfilling new columns.');
    }
    for (const link of after.links.filter((l) => l.table === table.uid && !before.links.some((b) => b.id === l.id && b.targetColumn === l.targetColumn))) {
      const parent = initial.get(link.target), field = old.columns.find((c) => c.uid === link.column);
      const to = parent?.columns.find((c) => c.uid === link.targetColumn);
      if (field && to) add('Orphan', [field], { parent: parent.id, key: to.name });
      else notes.add('Review the new relationship from ' + link.from + ' to ' + link.to + ' after backfilling.');
    }
  }
  const tables = new Map(before.tables.map((t) => [t.id, t]));
  function query(rule) {
    const from = tableName(tables.get(rule.table)), names = rule.names.map(quote), col = names[0];
    if (rule.kind === 'Duplicate') {
      const fields = names.join(', '), where = names.map((n) => n + ' IS NOT NULL').join(' AND ');
      return `SELECT ${fields}, count(*) AS copies FROM ${from} WHERE ${where} GROUP BY ${fields} HAVING count(*) > 1 LIMIT 100;`;
    }
    const prefix = `SELECT count(*) AS affected FROM ${from} AS s`;
    if (rule.kind === 'Needs backfill') return prefix + ';';
    if (rule.kind === 'Required') return prefix + ' WHERE ' + col + ' IS NULL;';
    if (rule.kind === 'Too long') return prefix + ` WHERE char_length(${col}::text) > ${rule.limit};`;
    if (rule.kind === 'Conversion') return prefix + ` WHERE ${col} IS NOT NULL AND NOT pg_catalog.pg_input_is_valid(${col}::text, '${rule.type}');`;
    return prefix + ` WHERE s.${col} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${tableName(tables.get(rule.parent))} AS p WHERE p.${quote(rule.key)} = s.${col});`;
  }
  const unique = [...new Map(rules.map((rule) => [JSON.stringify(rule), rule])).values()];
  return { rules: unique.map((r) => ({ ...r, sql: query(r), label: label(tables.get(r.table)) + '.' + r.names.join(', ') })), notes: [...notes] };
}

function accepts(value, type) {
  const text = String(value).trim();
  if (Object.hasOwn(integer, type)) {
    const max = 2 ** (integer[type] - 1);
    return /^[+-]?\d+$/.test(text) && BigInt(text) >= -BigInt(max) && BigInt(text) < BigInt(max);
  }
  if (type === 'bool' || type === 'boolean') return /^(true|false|yes|no|on|off|t|f|1|0)$/i.test(text);
  if (type === 'uuid') return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(text);
  if (type === 'date') return /^\d{4}-\d\d-\d\d$/.test(text) && Number.isFinite(Date.parse(text)) && new Date(text).toISOString().startsWith(text);
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(Number(text));
}

export function checkSamples(rules, text) {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('Use a sample up to 500 KB.');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Paste valid JSON.'); }
  const isRecord = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj);
  if (!isRecord(data) || !Object.values(data).every((rows) => Array.isArray(rows) && rows.every(isRecord))) throw new Error('Use an object of table names and row arrays.');
  const rowsFor = (id) => data[id] ?? (id.startsWith('public.') ? data[id.slice(7)] : null);
  return rules.map((rule) => {
    const rows = rowsFor(rule.table), parents = rule.parent && rowsFor(rule.parent);
    if (!Array.isArray(rows) || (rule.parent && !Array.isArray(parents))) return null;
    const keys = new Set(parents?.map((row) => row[rule.key]).filter((v) => v != null).map(String));
    const seen = new Map(), found = new Set();
    let unknown = 0;
    rows.forEach((row, i) => {
      if (rule.kind === 'Needs backfill') { found.add(i); return; }
      if (rule.names.some((key) => !Object.hasOwn(row, key))) { unknown++; return; }
      const values = rule.names.map((key) => row[key]), [value] = values;
      if (values.some((v) => v === null)) { if (rule.kind === 'Required') found.add(i); return; }
      if (rule.kind === 'Duplicate') {
        const key = JSON.stringify(values);
        if (seen.has(key)) { found.add(seen.get(key)); found.add(i); } else seen.set(key, i);
      }
      if ((rule.kind === 'Orphan' && !keys.has(String(value))) || (rule.kind === 'Too long' && [...String(value)].length > rule.limit)
        || (rule.kind === 'Conversion' && !accepts(value, rule.type))) found.add(i);
    });
    return { total: rows.length, affected: found.size, unknown, examples: [...found].slice(0, 10).map((i) => ({ number: i + 1, values: rule.names.map((key) => rows[i][key]) })) };
  });
}
