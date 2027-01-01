import assert from 'node:assert/strict';
import { it } from 'node:test';
import { parsePostgresSchema } from '../src/core/pgSchemaParser.js';
import { compareSchemas, driftPreview, mongoSnapshot, pgSnapshot, schemaDraft, schemaReport } from '../src/core/schemaComparison.js';
import { describeCollection } from '../src/core/mongo/profile.js';

const pg = (sql) => pgSnapshot(parsePostgresSchema(sql), sql, 'Local');
const mongo = (docs) => mongoSnapshot(describeCollection(docs, []), docs.length, 'Orders');

it('compares tables, nullability, foreign keys, checks and multi-column indexes without leaking literals', () => {
  const a = pg(`CREATE TABLE customers(id int primary key);
    CREATE TABLE app.orders (id integer PRIMARY KEY, amount int, buyer int REFERENCES customers(id), CONSTRAINT min_amt CHECK (amount > 0));
    CREATE INDEX find_orders ON app.orders (buyer, amount);`);
  const b = pg(`CREATE TABLE app.orders (id integer PRIMARY KEY, amount numeric NOT NULL, buyer int, "new field" text, flag text DEFAULT 'private-value');
    CREATE UNIQUE INDEX find_orders ON app.orders (amount, buyer);
    CREATE INDEX x ON app.orders (lower(flag));`);
  const rows = compareSchemas(a, b);
  const state = (path) => rows.find((item) => item.path === path)?.status;
  assert.equal(state('public.customers'), 'Missing');
  assert.equal(state('app.orders.id'), 'Matched');
  assert.equal(state('app.orders.min_amt'), 'Missing');
  assert.equal(state('app.orders.find_orders'), 'Changed');
  assert.equal(rows.find((item) => item.kind === 'Foreign key').status, 'Missing');
  assert.equal(b.warnings.length, 1);
  const sql = schemaDraft(a, rows);
  assert.match(sql, /ALTER TABLE app.orders ADD COLUMN "new field" text;/);
  assert.match(sql, /ALTER COLUMN amount TYPE numeric/);
  assert.match(sql, /ALTER COLUMN amount SET NOT NULL/);
  assert.doesNotMatch(sql, /DROP TABLE|DROP COLUMN|flag/);
  const preview = driftPreview(a, sql);
  assert.equal(preview.draft, sql);
  assert.match(preview.migrations[0].sql, /CREATE TABLE app.orders/);
  assert.doesNotMatch(JSON.stringify(b) + schemaReport(a, b, rows), /private-value/);
});

it('matches local and live aliases and handles dropped indexes, incomplete metadata and unsafe type text', () => {
  const ddl = 'CREATE TABLE users(id int primary key, name varchar(30)); CREATE INDEX ix ON users(name); DROP INDEX ix;';
  const source = pg(ddl), live = parsePostgresSchema(ddl);
  live.tables[0].columns[1].type = 'character varying(30)';
  const other = pgSnapshot(live, null, 'Live');
  assert.equal(other.warnings.length, 1);
  assert.ok(compareSchemas(source, other).every((item) => item.status === 'Matched'));
  live.tables[0].columns[1].type = 'text; EXTRA SQL';
  const unsafe = pgSnapshot(live, null, 'Live');
  assert.equal(schemaDraft(source, compareSchemas(source, unsafe)), '');
  assert.doesNotMatch(driftPreview(unsafe, '').migrations[0].sql, /EXTRA SQL/);
  assert.throws(() => compareSchemas(source, mongo([])), /database type/);
});

it('compares nested MongoDB field types and presence rates without retaining values or documents', () => {
  const a = mongo([{ p: { id: 'private-value' }, flag: 1 }, { p: { id: 'x' } }]);
  const b = mongo([{ p: { id: 1 }, flag: 2 }, { p: { id: 2 } }, { p: { id: 1 } }, { p: { id: 8 }, flag: 2 }]);
  const rows = compareSchemas(a, b);
  assert.equal(rows.find((r) => r.path === 'p.id').status, 'Changed');
  assert.equal(rows.find((r) => r.path === 'flag').status, 'Matched');
  assert.doesNotMatch(JSON.stringify(a) + schemaReport(a, b, rows), /private-value/);
  assert.ok(compareSchemas(a, mongo([])).every((row) => row.status === 'Missing'));
});
