import { TABLE_NAME, NAME } from './pgSchemaChanges.js';
import { splitStatements, splitQualifiedName, stripSqlComments, unquoteIdent, withoutRollbacks } from './sqlText.js';
import { sqlName } from './rehearsal/words.js';

const addIndex = new RegExp(`^CREATE\\s+(UNIQUE\\s+)?INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?(${NAME})\\s+ON\\s+(${TABLE_NAME})\\s*(?:USING\\s+(\\w+)\\s*)?\\(([^()]*)\\)$`, 'i');
const dropIndex = new RegExp(`^DROP\\s+INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+EXISTS\\s+)?(${TABLE_NAME})$`, 'i');

function ddlIndexes(ddl) {
  const indexes = new Map();
  let skipped = 0;
  for (const { text } of splitStatements(stripSqlComments(withoutRollbacks(ddl)))) {
    const drop = text.match(dropIndex);
    if (drop) {
      const { schema, name } = splitQualifiedName(drop[1]);
      indexes.delete(JSON.stringify([schema, name]));
    } else if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(text)) {
      const match = text.match(addIndex);
      if (!match) { skipped++; continue; }
      const columns = match[5].split(',').map((col) => col.trim());
      if (!columns.every((col) => new RegExp(`^${NAME}$`).test(col))) { skipped++; continue; }
      const table = splitQualifiedName(match[3]), name = unquoteIdent(match[2]);
      indexes.set(JSON.stringify([table.schema, name]), {
        table: table.schema + '.' + table.name, name, unique: !!match[1], method: match[4] || 'btree', columns: columns.map(unquoteIdent),
      });
    }
  }
  return { indexes: [...indexes.values()], skipped };
}

function entry(kind, owner, name, value, extra) {
  return { id: JSON.stringify([kind, owner, name]), kind, path: owner ? [owner, name].filter(Boolean).join('.') : name, value, ...extra };
}

function typeOf(type) {
  return type.replace(/^character varying\b/i, 'varchar').replace(/^timestamp with time zone$/i, 'timestamptz')
    .replace(/^timestamp without time zone$/i, 'timestamp').replace(/^(?:int|int4)$/i, 'integer').replace(/^bool$/i, 'boolean');
}

// Pin just the schema. Never keep comments, default expressions, connection URLs, documents or query results.
export function pgSnapshot(schema, ddl, label) {
  const rows = [], tables = [], warnings = [];
  const { indexes = [], skipped = 0 } = ddl == null ? schema : ddlIndexes(ddl);
  if (skipped) warnings.push(`Skipped ${skipped} unsupported index definitions.`);
  if (ddl == null && !schema.indexes) warnings.push('Index metadata unavailable. Refresh with an updated server.');
  if (schema.warnings?.length) warnings.push('The schema parser reported warnings. Review the DDL.');
  for (const table of schema.tables) {
    const owner = table.id, sql = sqlName(table.schema) + '.' + sqlName(table.name);
    rows.push(entry('Table', owner, '', 'Present'));
    const columns = table.columns.map((column) => {
      const { name, primaryKey, nullable, generated, unique } = column;
      const type = typeOf(column.type), hasDefault = column.defaultValue != null;
      const flags = [nullable ? 'NULL' : 'NOT NULL', primaryKey ? 'PK' : unique ? 'UNIQUE' : '', generated && 'generated ' + generated, hasDefault && 'default'].filter(Boolean).join(' ');
      rows.push(entry('Column', owner, name, type + ' ' + flags, {
        table: { name: table.name, schema: table.schema, id: owner }, sql, name, type, nullable, required: !!(primaryKey || generated || hasDefault || unique || column.foreignKey),
      }));
      return { name, type, nullable };
    });
    tables.push({ sql, columns });
    for (const rule of table.checks || []) rows.push(entry('Check', owner, rule.name, 'Present'));
  }
  for (const rel of schema.relations) {
    rows.push(entry('Foreign key', rel.fromTable, rel.fromColumn + ' → ' + rel.toTable + '.' + rel.toColumn, 'Present'));
  }
  const visible = new Set(schema.tables.map((table) => table.id));
  for (const index of indexes) {
    if (!visible.has(index.table)) continue;
    const value = `${index.unique ? 'UNIQUE ' : ''}${index.method.toLowerCase()} (${index.columns.join(', ')})`;
    rows.push(entry('Index', index.table, index.name, value));
  }
  return { engine: 'PostgreSQL', label, rows, tables, warnings, indexData: ddl != null || !!schema.indexes };
}

export function mongoSnapshot(profile, total, label) {
  const rows = profile.fields.map(({ path, types, present }) => {
    const type = [...types].sort().join(' | ');
    return entry('Field', '', path, `${type} · ${present}/${total}`, { signature: [type, present / total].join(' ') });
  });
  return { engine: 'MongoDB', label, rows, warnings: ['Field types and presence are based on samples only.'], total };
}

export function compareSchemas(before, after) {
  if (before.engine !== after.engine) throw new Error('Choose snapshots of the same database type.');
  const left = new Map(before.rows.map((row) => [row.id, row]));
  const right = new Map(after.rows.map((row) => [row.id, row]));
  return [...new Set([...left.keys(), ...right.keys()])].map((id) => {
    const a = left.get(id), b = right.get(id), { kind, path } = a || b;
    const status = !a ? 'Added' : !b ? 'Missing' : (a.signature ?? a.value) !== (b.signature ?? b.value) ? 'Changed' : 'Matched';
    return { id, kind, path, status, before: a, after: b };
  }).filter(({ kind }) => kind !== 'Index' || (before.indexData && after.indexData));
}

// Only propose standalone column changes. Don't guess a rename, drop data or replay arbitrary SQL.
const simple = /^(?:(?:smallint|integer|bigint|real|double precision|boolean|text|date|uuid|jsonb?|bytea|timestamp|timestamptz|time|inet)|(?:varchar|char|numeric|decimal)(?:\(\d+(?:,\s*\d+)?\))?)(?:\[\])?$/i;
export function schemaDraft(snapshot, rows) {
  const tables = new Set(snapshot.tables.map((t) => t.sql)), edits = [];
  for (const { status, kind, before, after } of rows) {
    if (kind !== 'Column' || !after || !tables.has(after.sql) || !simple.test(after.type)) continue;
    const table = 'ALTER TABLE ' + after.sql, name = sqlName(after.name);
    if (status === 'Added' && !after.required && after.nullable) edits.push(`${table} ADD COLUMN ${name} ${after.type};`);
    if (status !== 'Changed' || before.required || after.required) continue;
    if (after.type !== before.type) edits.push(`${table} ALTER COLUMN ${name} TYPE ${after.type};`);
    if (after.nullable !== before.nullable) edits.push(`${table} ALTER COLUMN ${name} ${after.nullable ? 'DROP' : 'SET'} NOT NULL;`);
  }
  return edits.join('\n');
}

export function driftPreview(snapshot, draft) {
  const sql = snapshot.tables.map((table) => {
    const columns = table.columns.map((c) => `  ${sqlName(c.name)} ${simple.test(c.type) ? c.type : 'text'}${c.nullable ? '' : ' NOT NULL'}`);
    return `CREATE TABLE ${table.sql} (\n${columns.join(',\n')}\n);`;
  }).join('\n');
  const title = 'Pinned DB Schema structure';
  return { kind: 'comparison', migrations: [{ name: title, title, path: '', folder: '', version: '', sql }], draft };
}

export function schemaReport(before, after, rows) {
  return JSON.stringify({
    engine: before.engine, baseline: before.label, current: after.label, warnings: [...new Set([...before.warnings, ...after.warnings])],
    ...(before.engine === 'MongoDB' && { sampleSizes: [before.total, after.total] }),
    differences: rows.filter((row) => row.status !== 'Matched').map(({ status, kind, path, before: a, after: b }) =>
      ({ status, kind, path, baseline: a?.value ?? null, current: b?.value ?? null })),
  }, null, 2);
}
