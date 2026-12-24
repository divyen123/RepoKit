import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePostgresSchema, SAMPLE_PG_SCHEMA } from '../src/core/pgSchemaParser.js';
import { SAMPLE_PROMPT_WORKSPACE } from '../src/core/promptEval.js';
import { checkPromptTable, fixPromptTable, suggestTable } from '../src/core/promptTableCheck.js';
import { fixSchema } from '../src/core/schemaFix.js';

const tableOf = (columns, sql = '') => { const parsed = parsePostgresSchema(`${sql} CREATE TABLE t (${columns});`); return { table: parsed.tables[0], options: parsed }; };
const object = (properties, more = {}) => JSON.stringify({ type: 'object', required: Object.keys(properties), properties, ...more });
/** One field, fixed for one column: its new schema, and what is still reported. */
function fixed(column, field, { sql, more } = {}) {
  const { table, options } = tableOf(column, sql), name = table.columns[0].name;
  const text = fixPromptTable(object({ [name]: field }, more), table, options);
  return { field: JSON.parse(text).properties[name], root: JSON.parse(text), left: checkPromptTable(text, table, options).rows[0].found.filter((f) => f.level !== 'note') };
}

describe('one-click schema fixes', () => {
  it('makes the two changes the sample needs, and nothing else', () => {
    const parsed = parsePostgresSchema(SAMPLE_PG_SCHEMA), before = SAMPLE_PROMPT_WORKSPACE.evaluator.schema;
    const table = suggestTable(before, parsed.tables), text = fixPromptTable(before, table, parsed);
    assert.deepEqual(checkPromptTable(text, table, parsed).counts, { problem: 0, risk: 0, unsaved: 0 });
    const want = JSON.parse(before);
    want.properties.category.enum = want.properties.category.enum.filter((value) => value !== 'feature');
    want.properties.summary.maxLength = 80;
    assert.deepEqual(JSON.parse(text), want);
    assert.equal(text, JSON.stringify(want, null, 2));
  });

  it('applies a single suggestion without touching the others', () => {
    const text = fixSchema(object({ a: { type: 'string' }, b: { type: 'string' } }), 'b', { op: 'set', values: { maxLength: 5 } });
    assert.deepEqual(JSON.parse(text).properties, { a: { type: 'string' }, b: { type: 'string', maxLength: 5 } });
  });

  it('clears each kind of finding it offers to fix', () => {
    const cases = [
      ['s varchar(20)', { type: 'string' }, { type: 'string', maxLength: 20 }],
      ['s varchar(20)', { type: 'string', maxLength: 90 }, { type: 'string', maxLength: 20 }],
      ['s text CHECK (char_length(s) >= 3)', { type: 'string' }, { type: 'string', minLength: 3 }],
      ["s text CHECK (s IN ('Low','High'))", { type: 'string', enum: ['low', 'high'] }, { type: 'string', enum: ['Low', 'High'] }],
      ["s text CHECK (s IN ('a','b'))", { type: 'string', enum: ['a', 'c'] }, { type: 'string', enum: ['a'] }],
      ["s text CHECK (s IN ('a','b'))", { type: 'string' }, { type: 'string', enum: ['a', 'b'] }],
      ['s timestamptz', { type: 'string' }, { type: 'string', format: 'date-time' }],
      ['s integer', { type: 'number' }, { type: 'integer' }],
      ['s integer CHECK (s > 0 AND s <= 5)', { type: 'integer' }, { type: 'integer', exclusiveMinimum: 0, maximum: 5 }],
      ['s integer CHECK (s < 5)', { type: 'integer', maximum: 9 }, { type: 'integer', exclusiveMaximum: 5 }],
      ['s text NOT NULL', { type: ['string', 'null'] }, { type: 'string' }],
      ['s text NOT NULL', { anyOf: [{ type: 'string' }, { type: 'null' }] }, { type: 'string' }],
      ['s text NOT NULL', { type: 'string', nullable: true }, { type: 'string' }],
      ['s varchar(9)', {}, { type: 'string', maxLength: 9 }],
      ['s varchar(9)[]', { type: 'array', items: { type: 'string' } }, { type: 'array', items: { type: 'string', maxLength: 9 } }],
    ];
    for (const [column, before, after] of cases) {
      const result = fixed(column, before);
      assert.deepEqual(result.field, after, column + ' ' + JSON.stringify(before));
      assert.deepEqual(result.left, [], column + ' ' + JSON.stringify(before));
    }
  });

  it('marks a missing field as required', () => {
    const { root, left } = fixed('s text NOT NULL', { type: 'string' }, { more: { required: [] } });
    assert.deepEqual([root.required, left], [['s'], []]);
    // Fields that were already required stay so, and none is listed twice.
    const two = object({ a: {}, b: {} }), after = JSON.parse(fixSchema(JSON.stringify({ ...JSON.parse(two), required: ['a'] }), 'b', { op: 'require' }));
    assert.deepEqual(after.required, ['a', 'b']);
    assert.deepEqual(JSON.parse(fixSchema(two, 'b', { op: 'require' })).required, ['a', 'b']);
  });

  it('changes only the field when a definition is shared', () => {
    const { table, options } = tableOf('a varchar(5), b text');
    const text = fixPromptTable(object({ a: { $ref: '#/$defs/Name' }, b: { $ref: '#/$defs/Name' } }, { $defs: { Name: { type: 'string', maxLength: 50 } } }), table, options);
    const root = JSON.parse(text);
    assert.deepEqual([root.properties.a, root.properties.b, root.$defs.Name], [{ type: 'string', maxLength: 5 }, { $ref: '#/$defs/Name' }, { type: 'string', maxLength: 50 }]);
  });

  it('reaches fields inside lists, wrapped lists and combined schemas', () => {
    const { table, options } = tableOf('a varchar(5), b integer');
    const row = { type: 'object', required: ['a', 'b'], properties: { a: { type: 'string' }, b: { type: 'integer' } } };
    for (const [schema, read] of [
      [{ type: 'array', items: row }, (s) => s.items.properties.a],
      [{ type: 'object', required: ['rows'], properties: { rows: { type: 'array', items: row } } }, (s) => s.properties.rows.items.properties.a],
      [{ allOf: [row, { type: 'object' }] }, (s) => s.allOf[0].properties.a],
      [{ $ref: '#/$defs/Row', $defs: { Row: row } }, (s) => s.$defs.Row.properties.a],
    ]) assert.equal(read(JSON.parse(fixPromptTable(JSON.stringify(schema), table, options))).maxLength, 5, JSON.stringify(schema));
  });

  it('offers no change it cannot stand behind', () => {
    const patchOf = (column, field) => { const { table, options } = tableOf(column); return checkPromptTable(object({ s: field }), table, options).rows[0].found.map((f) => f.patch); };
    assert.deepEqual(patchOf('s integer', { type: 'string' }), [null]);
    assert.deepEqual(patchOf("s text CHECK (s IN ('a','b'))", { type: 'string', enum: ['x', 'y'] }), [null, null]);
    assert.equal(fixSchema('{ not json', 's', { op: 'require' }), '{ not json');
    assert.equal(fixSchema(object({ a: {} }), 'missing', { op: 'require' }), object({ a: {} }));
  });

  it('keeps the indentation of the schema', () => {
    const text = JSON.stringify({ type: 'object', properties: { s: { type: 'string' } } }, null, '\t');
    assert.match(fixSchema(text, 's', { op: 'require' }), /^\{\n\t"type"/);
  });
});
