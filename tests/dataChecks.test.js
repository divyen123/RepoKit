import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../src/core/rehearsal/film.js';
import { dataChecks, checkSamples } from '../src/core/rehearsal/dataChecks.js';

const changes = (sql) => dataChecks(buildFilm([{ sql: 'CREATE TABLE companies(id serial PRIMARY KEY); CREATE TABLE users (id serial PRIMARY KEY, name text, account_id integer, age text);' }, { sql }]), 1);

test('checks original names for nulls, length, duplicate values, conversions and orphaned foreign keys', () => {
  const { rules } = changes('ALTER TABLE users ALTER COLUMN name TYPE varchar(4), ALTER COLUMN name SET NOT NULL, ADD CONSTRAINT uq UNIQUE(name), ADD CONSTRAINT fk FOREIGN KEY (account_id) REFERENCES companies(id); ALTER TABLE users ALTER COLUMN age TYPE integer; ALTER TABLE users RENAME COLUMN name TO title;');
  const rows = checkSamples(rules, JSON.stringify({ users: [{ name: null, account_id: 1, age: '2147483648' }, { name: 'alice', age: '2', account_id: 3 }, { name: 'alice', age: null, account_id: null }, {}], companies: [{ id: 1 }] }));
  assert.deepEqual(Object.fromEntries(rules.map((r, i) => [r.kind, rows[i].affected])), { Required: 1, 'Too long': 2, Duplicate: 2, Conversion: 1, Orphan: 1 });
  assert.ok(rows.every((r) => r.unknown === 1));
  assert.ok(rules.every(({ sql }) => sql.startsWith('SELECT ') && !/alice|title/.test(sql)));
  assert.equal(checkSamples(rules, '{}')[0], null);
});
test('composite indexes exclude nulls and new required fields need a backfill', () => {
  const { rules } = changes('CREATE UNIQUE INDEX pair ON users(name,age); ALTER TABLE users ADD COLUMN email text NOT NULL;');
  const samples = checkSamples(rules, '{"users":[{"name":"a","age":1},{"name":"a","age":1},{"name":"a","age":null}]}');
  assert.deepEqual(samples.map((s) => s.affected), [3, 2]);
  assert.match(rules[1].sql, /GROUP BY "name", "age"/);
});
test('bad samples never produce a pass', () => {
  for (const raw of ['bad', '[]', '{"users":[null]}', ' '.repeat(512001)]) assert.throws(() => checkSamples([], raw));
});
