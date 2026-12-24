import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { columnRules, readCheck } from '../src/core/columnRules.js';
import { buildTraceIndex, findTarget } from '../src/core/impact/trace.js';
import { findSqlPaths, parsePostgresSchema, SAMPLE_PG_SCHEMA } from '../src/core/pgSchemaParser.js';
import { runEvaluator, SAMPLE_PROMPT_WORKSPACE } from '../src/core/promptEval.js';
import { readOutputFields } from '../src/core/promptOutput.js';
import { checkPromptTable, suggestTable } from '../src/core/promptTableCheck.js';

const object = (properties, required = Object.keys(properties)) => ({ type: 'object', required, properties });
/** The result for one field saved to one column. */
function check(column, field, { sql = '', required } = {}) {
  const parsed = parsePostgresSchema(`${sql} CREATE TABLE t (${column});`);
  const name = parsed.tables[0].columns[0].name;
  const [row] = checkPromptTable(object({ [name]: field }, required), parsed.tables[0], parsed).rows;
  return { level: row.level, text: row.found.map((f) => `${f.text} ${f.fix}`).join(' ') };
}

describe('database check: sample', () => {
  const parsed = parsePostgresSchema(SAMPLE_PG_SCHEMA), schema = SAMPLE_PROMPT_WORKSPACE.evaluator.schema;

  it('picks the ticket table and finds the rejected category and the missing length limit', () => {
    const table = suggestTable(schema, parsed.tables);
    assert.equal(table.id, 'public.support_tickets');
    const result = checkPromptTable(schema, table, parsed);
    assert.deepEqual(result.rows.map((r) => [r.field, r.column, r.level]), [['category', 'category', 'problem'], ['priority', 'priority', 'ok'], ['summary', 'summary', 'risk']]);
    assert.match(result.rows[0].found[0].text, /rejects `feature`/);
    assert.match(result.rows[2].found[0].fix, /"maxLength": 80/);
    assert.deepEqual(result.needed, ['project_id', 'body']);
    assert.deepEqual(result.counts, { problem: 1, risk: 1, unsaved: 0 });
  });

  it('has nothing left to report once the suggested changes are made', () => {
    const fixed = JSON.parse(schema);
    fixed.properties.category.enum = ['billing', 'bug', 'security'];
    fixed.properties.summary.maxLength = 80;
    assert.deepEqual(checkPromptTable(fixed, suggestTable(schema, parsed.tables), parsed).counts, { problem: 0, risk: 0, unsaved: 0 });
  });
});

describe('database check: comparisons', () => {
  it('compares listed answers with enums and CHECK lists', () => {
    const sql = "CREATE TYPE mood AS ENUM ('ok', 'bad');";
    assert.equal(check('mood mood NOT NULL', { enum: ['ok'] }, { sql }).level, 'ok');
    assert.match(check('mood mood NOT NULL', { enum: ['OK'] }, { sql }).text, /Spell it `ok`/);
    assert.match(check('mood mood', { type: 'string' }, { sql }).text, /can return anything.*"enum": \["ok","bad"\]/);
    assert.equal(check("kind text CHECK (kind IN ('a', 'b'))", { const: 'c' }).level, 'problem');
    assert.match(check('moods mood[]', { type: 'array', items: { enum: ['meh'] } }, { sql }).text, /Each item: The database rejects `meh`/);
  });

  it('compares text lengths', () => {
    assert.equal(check('a varchar(20)', { type: 'string', maxLength: 20 }).level, 'ok');
    assert.equal(check('a varchar(20)', { type: 'string' }).level, 'risk');
    assert.match(check('a varchar(20)', { type: 'string', maxLength: 50 }).text, /allows 50 characters, but this column holds 20/);
    assert.equal(check('a varchar(3)', { enum: ['four'] }).level, 'problem');
    assert.match(check("a text CHECK (a <> '')", { type: 'string' }).text, /can return empty text/);
    assert.equal(check('a text CHECK (char_length(a) BETWEEN 2 AND 5)', { type: 'string', minLength: 2, maxLength: 5 }).level, 'ok');
    assert.equal(check('a text', { type: 'string' }).level, 'ok');
  });

  it('compares number ranges, precision and decimals', () => {
    assert.match(check('n int CHECK (n BETWEEN 1 AND 5)', { type: 'integer' }).text, /from 1 up to 5.*"minimum": 1 and "maximum": 5/);
    assert.equal(check('n int CHECK (n > 0)', { type: 'integer', minimum: 0 }).level, 'problem');
    assert.equal(check('n int CHECK (n > 0)', { type: 'integer', minimum: 1 }).level, 'ok');
    assert.match(check('n numeric(5,2)', { type: 'number' }).text, /up to 999\.99.*"maximum": 999\.99.*rounds this to 2 decimals/);
    assert.equal(check('n numeric(5,2)', { type: 'number', maximum: 100 }).level, 'ok');
    assert.equal(check('n int', { type: 'integer' }).level, 'ok');
    assert.equal(check('n smallint', { type: 'integer' }).level, 'risk');
    assert.equal(check('n int', { type: 'number' }).level, 'risk');
    assert.equal(check('n int CHECK (n < 3)', { enum: [1, 2, 3] }).level, 'problem');
  });

  it('compares types', () => {
    assert.equal(check('a int', { type: 'string' }).level, 'problem');
    assert.equal(check('a int', { enum: ['1', '2'] }).level, 'ok');
    assert.equal(check('a boolean', { type: 'string' }).level, 'problem');
    assert.equal(check('a boolean', { enum: ['yes', 'no'] }).level, 'ok');
    assert.equal(check('a jsonb', { type: 'object' }).level, 'ok');
    assert.equal(check('a text[]', { type: 'string' }).level, 'problem');
    assert.equal(check('a timestamptz', { type: 'string' }).level, 'risk');
    assert.equal(check('a timestamptz', { type: 'string', format: 'date-time' }).level, 'ok');
    assert.equal(check('a uuid', { type: 'integer' }).level, 'problem');
    assert.equal(check('a date', { enum: ['soon'] }).level, 'problem');
    assert.equal(check('a date', { enum: ['2026-12-23'] }).level, 'ok');
    assert.equal(check('a varchar(3)', { type: 'integer' }).level, 'risk');
    assert.equal(check('a varchar(3)', { type: 'integer', minimum: 0, maximum: 100 }).level, 'ok');
    assert.equal(check('a text', {}).level, 'risk');
  });

  it('compares missing and null answers', () => {
    assert.match(check('a text NOT NULL', { type: ['string', 'null'] }).text, /can return null/);
    assert.match(check('a text NOT NULL', { type: 'string' }, { required: [] }).text, /can leave this out.*Add "a" to "required"/);
    assert.equal(check("a text NOT NULL DEFAULT ''", { type: 'string' }, { required: [] }).level, 'ok');
    assert.equal(check('a text', { anyOf: [{ type: 'string' }, { type: 'null' }] }, { required: [] }).level, 'ok');
    assert.equal(check('a int GENERATED ALWAYS AS IDENTITY', { type: 'integer' }).level, 'problem');
  });

  it('says so when it cannot compare something', () => {
    assert.equal(check('a inet', { type: 'string' }).level, 'unknown');
    assert.match(check("a text CHECK (a ~ '^x')", { type: 'string' }).text, /can't read this rule: `a ~ '\^x'`/);
  });

  it('matches names across styles, and lets a field be mapped or left out', () => {
    const { tables: [table] } = parsePostgresSchema('CREATE TABLE t (due_date date, title text, note text);');
    const schema = object({ dueDate: { type: 'string', format: 'date' }, heading: { type: 'string' } });
    assert.deepEqual(checkPromptTable(schema, table).rows.map((r) => [r.column, r.level]), [['due_date', 'ok'], ['', 'unsaved']]);
    assert.deepEqual(checkPromptTable(schema, table, { chosen: { heading: 'title', dueDate: '' } }).rows.map((r) => [r.column, r.level]), [['', 'unsaved'], ['title', 'ok']]);
    assert.deepEqual(checkPromptTable(schema, table, { chosen: { heading: 'note', dueDate: 'note' } }).counts.problem, 2);
    assert.equal(suggestTable(object({ title: {}, unrelated: {}, other: {} }), [table]), null);
  });
});

describe('database check: JSON Schema', () => {
  it('reads lists, wrapped lists, references and combined schemas', () => {
    const row = object({ a: { type: 'string' } });
    assert.equal(readOutputFields({ type: 'array', items: row }).fields[0].name, 'a');
    assert.match(readOutputFields(object({ tickets: { type: 'array', items: { $ref: '#/$defs/row' } } })).list || '', /^$/);
    const wrapped = readOutputFields({ ...object({ tickets: { type: 'array', items: { $ref: '#/$defs/row' } } }), $defs: { row } });
    assert.deepEqual([wrapped.fields.map((f) => f.name), wrapped.list], [['a'], 'Each item in "tickets" is checked as one row.']);
    const [field] = readOutputFields({ allOf: [object({ b: { oneOf: [{ const: 'x' }, { const: 'y' }, { type: 'null' }] } })] }).fields;
    assert.deepEqual([field.values, field.nullable, field.required], [['x', 'y'], true, true]);
  });

  it('explains a schema it cannot use', () => {
    assert.match(checkPromptTable('{ nope', { columns: [] }).error, /not valid JSON/);
    assert.match(checkPromptTable('{"type":"string"}', { columns: [] }).error, /no "properties"/);
    assert.match(checkPromptTable('null', { columns: [] }).error, /no "properties"/);
    const loop = { $ref: '#/$defs/a', $defs: { a: { $ref: '#/$defs/a' } } };
    assert.match(readOutputFields(loop).error, /no "properties"/);
  });

  it('has an evaluator that enforces the limits it suggests', () => {
    const evaluate = (schema, value) => runEvaluator({ type: 'json_schema', schema: object({ a: schema }) }, JSON.stringify({ a: value })).pass;
    assert.equal(evaluate({ type: 'string', maxLength: 3 }, 'four'), false);
    assert.equal(evaluate({ type: ['string', 'null'] }, null), true);
    assert.equal(evaluate({ type: ['string', 'null'] }, 4), false);
    assert.equal(evaluate({ type: 'number', exclusiveMaximum: 1000 }, 1000), false);
  });
});

describe('column rules', () => {
  it('reads rules the way PostgreSQL prints them', () => {
    assert.deepEqual(readCheck("CHECK (((priority)::text = ANY ((ARRAY['low'::character varying, 'high'::character varying])::text[])))"), [{ column: 'priority', values: ['low', 'high'] }]);
    assert.deepEqual(readCheck("((score >= (0)::numeric) AND (score < '100'::numeric))"), [
      { column: 'score', min: { value: 0, exclusive: false } }, { column: 'score', max: { value: 100, exclusive: true } }]);
    assert.deepEqual(readCheck("(length(TRIM(BOTH FROM name)) > 0)"), [{ column: 'name', minLength: 1 }]);
    assert.deepEqual(readCheck("a IS NULL OR a = 'x' OR a = 'it''s, AND'"), [{ column: 'a', values: ['x', "it's, AND"] }]);
    assert.deepEqual(readCheck("status = ANY ('{a,\"b\"}'::text[])"), [{ column: 'status', values: ['a', 'b'] }]);
  });

  it('keeps only the unreadable part of a mixed rule, for the columns it names', () => {
    const { tables: [table] } = parsePostgresSchema("CREATE TABLE t (a int CHECK (a > 1 AND a < b), b int, c text DEFAULT 'a < b');");
    assert.deepEqual(table.columns.map((c) => columnRules(c, table).unread), [['a < b'], ['a < b'], []]);
    assert.deepEqual(columnRules(table.columns[0], table).min, { value: 1, exclusive: true });
  });
});

describe('SQL migrations', () => {
  const table = (sql, name) => parsePostgresSchema(sql).tables.find((t) => t.name === name);

  it('applies column, constraint and table changes in order', () => {
    const t = table(`CREATE TABLE a (id serial, "odd (name)" text, n int NOT NULL CHECK (n > 1), kind varchar(10) CHECK (kind IN ('n', 'kind')));
      ALTER TABLE a ADD COLUMN IF NOT EXISTS extra numeric(5, 2) NOT NULL, ADD COLUMN n text, DROP COLUMN "odd (name)";
      ALTER TABLE a ALTER COLUMN kind TYPE varchar(40) USING kind::varchar, ALTER n DROP NOT NULL, ALTER COLUMN n SET DEFAULT 4;
      ALTER TABLE a DROP CONSTRAINT a_n_check; ALTER TABLE a RENAME COLUMN kind TO category; ALTER TABLE a RENAME TO b;`, 'b');
    assert.deepEqual(t.columns.map((c) => [c.name, c.type, c.nullable, c.defaultValue]), [
      ['id', 'serial', false, null], ['n', 'int', true, '4'], ['category', 'varchar(40)', true, null], ['extra', 'numeric(5, 2)', false, null]]);
    assert.deepEqual(t.checks.map((c) => c.expression), ["category IN ('n', 'kind')"]);
  });

  it('follows enum changes, including a replaced enum', () => {
    const { enums, tables } = parsePostgresSchema(`DO $$ BEGIN CREATE TYPE "public"."Role" AS ENUM('a', 'b'); EXCEPTION WHEN duplicate_object THEN null; END $$;
      CREATE TABLE u ("role" "public"."Role" NOT NULL, roles "Role"[]);
      ALTER TYPE "Role" ADD VALUE 'z' BEFORE 'b'; ALTER TYPE "Role" RENAME VALUE 'a' TO 'first';
      CREATE TYPE "Role_new" AS ENUM ('first', 'last'); ALTER TABLE u ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
      ALTER TYPE "Role" RENAME TO "Role_old"; ALTER TYPE "Role_new" RENAME TO "Role";`);
    assert.deepEqual(enums, { Role_old: ['first', 'z', 'b'], Role: ['first', 'last'] });
    assert.deepEqual(tables[0].columns.map((c) => c.type), ['Role', 'Role_old[]']);
  });

  it('ignores rollback steps and a DROP TABLE before the table is created again', () => {
    assert.ok(table('DROP TABLE IF EXISTS a; CREATE TABLE a (id int);', 'a'));
    assert.equal(table('CREATE TABLE a (id int); DROP TABLE a;', 'a'), undefined);
    assert.ok(table('-- +goose Up\nCREATE TABLE a (id int);\n-- +goose Down\nDROP TABLE a;', 'a'));
    assert.deepEqual(findSqlPaths({ 'm/1.up.sql': {}, 'm/1.down.sql': {}, 'm/countdown.sql': {} }), ['m/1.up.sql', 'm/countdown.sql']);
  });

  it('keeps a rollback from hiding a column in the impact map', () => {
    const index = buildTraceIndex([
      { path: 'db/1.sql', content: '-- migrate:up\nCREATE TABLE a (id int);\nALTER TABLE a ADD COLUMN note text;\n-- migrate:down\nALTER TABLE a DROP COLUMN note;' },
      { path: 'db/2.down.sql', content: 'ALTER TABLE a DROP COLUMN id;' },
    ]);
    assert.deepEqual(findTarget(index, { kind: 'column', table: 'a', column: 'note' }).definitions, [{ path: 'db/1.sql', line: 3 }]);
    assert.ok(findTarget(index, { kind: 'column', table: 'a', column: 'id' }));
  });
});
