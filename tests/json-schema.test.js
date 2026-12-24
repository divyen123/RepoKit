import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkAnswer, evaluateJsonSchema, schemaProblem } from '../src/core/jsonSchema.js';
import { runEvaluator } from '../src/core/promptEval.js';

/** Every `good` answer must fit the schema, and every `bad` one must not. */
function table(schema, good, bad) {
  assert.equal(schemaProblem(schema), '');
  for (const answer of good) assert.equal(checkAnswer(answer, schema), '', `${JSON.stringify(answer)} should fit ${JSON.stringify(schema)}`);
  for (const answer of bad) assert.notEqual(checkAnswer(answer, schema), '', `${JSON.stringify(answer)} should not fit ${JSON.stringify(schema)}`);
}

describe('JSON Schema: values', () => {
  it('checks types, listed values and null', () => {
    table({ type: 'integer' }, [1, 1.0], [1.5, '1', null]);
    table({ type: ['string', 'null'] }, ['a', null], [1]);
    table({ type: 'string', nullable: true }, ['a', null], [1]);
    table({ enum: ['a', 1, { x: 1, y: 2 }] }, ['a', 1, { y: 2, x: 1 }], ['b', '1', { x: 1 }]);
    table({ const: [1] }, [[1]], [[2], 1]);
  });

  it('checks text', () => {
    table({ minLength: 2, maxLength: 3 }, ['ab', '😀😀😀', 5], ['a', 'abcd']);
    table({ pattern: '^\\p{L}+$' }, ['né'], ['a1']);
    table({ format: 'date' }, ['2028-02-29'], ['2026-02-29', '2026-13-01', 'soon']);
    table({ format: 'date-time' }, ['2026-12-23T10:00:00Z', '2026-12-23T10:00:00.5+05:30'], ['2026-12-23', '2026-12-23T25:00:00Z', '2026-12-23T10:00:00']);
    table({ format: 'uuid' }, ['00000000-0000-4000-8000-000000000001'], ['1234']);
    table({ format: 'email' }, ['me@example.test'], ['me@', 'a b@c.de']);
    table({ format: 'uri' }, ['https://example.test/a'], ['example', '/a']);
    table({ format: 'made-up' }, ['anything'], []);
  });

  it('checks numbers', () => {
    table({ minimum: 1, maximum: 5 }, [1, 5], [0, 6]);
    table({ exclusiveMinimum: 0, exclusiveMaximum: 1 }, [0.5], [0, 1]);
    table({ minimum: 0, exclusiveMinimum: true }, [1], [0]);
    table({ multipleOf: 0.01 }, [0.07, 1.1], [0.075]);
  });
});

describe('JSON Schema: lists and objects', () => {
  it('checks every item in a list', () => {
    table({ type: 'array', items: { enum: ['a', 'b'] }, minItems: 1, maxItems: 2 }, [['a'], ['a', 'b']], [[], ['a', 'c'], ['a', 'b', 'a']]);
    table({ uniqueItems: true }, [[1, '1']], [[{ a: 1, b: 2 }, { b: 2, a: 1 }]]);
    table({ prefixItems: [{ type: 'string' }], items: false }, [['a'], []], [[1], ['a', 'b']]);
    table({ items: [{ type: 'string' }], additionalItems: { type: 'number' } }, [['a', 1]], [['a', 'b']]);
    table({ contains: { const: 1 }, maxContains: 1 }, [[1, 2]], [[2], [1, 1]]);
  });

  it('checks fields, and extra fields when they are not allowed', () => {
    table({ required: ['a'], properties: { a: { type: 'string' } } }, [{ a: 'x', b: 1 }, 'not an object'], [{}, { a: 1 }]);
    table({ properties: { a: {} }, additionalProperties: false }, [{ a: 1 }], [{ b: 1 }]);
    table({ patternProperties: { '^n_': { type: 'number' } }, additionalProperties: { type: 'string' } }, [{ n_a: 1, b: 'x' }], [{ n_a: 'x' }, { b: 1 }]);
    table({ propertyNames: { maxLength: 2 }, minProperties: 1, maxProperties: 2 }, [{ ab: 1 }], [{}, { abc: 1 }, { a: 1, b: 1, c: 1 }]);
    table({ dependentRequired: { a: ['b'] } }, [{ b: 1 }, { a: 1, b: 1 }], [{ a: 1 }]);
    table({ required: ['toString'] }, [{ toString: 1 }], [{}]);
  });
});

describe('JSON Schema: combined schemas', () => {
  it('checks allOf, anyOf, oneOf, not and if', () => {
    table({ allOf: [{ minimum: 1 }, { maximum: 3 }] }, [2], [0, 4]);
    table({ anyOf: [{ type: 'string' }, { type: 'null' }] }, ['a', null], [1]);
    table({ oneOf: [{ minimum: 5 }, { multipleOf: 2 }] }, [7, 2], [3, 6]);
    table({ not: { type: 'null' } }, [1], [null]);
    table({ if: { properties: { kind: { const: 'bug' } } }, then: { required: ['steps'] }, else: { required: ['note'] } }, [{ kind: 'bug', steps: 1 }, { kind: 'x', note: 1 }], [{ kind: 'bug' }, { kind: 'x' }]);
  });

  it('follows references, including a schema that contains itself', () => {
    table({ properties: { a: { $ref: '#/$defs/a~1b' } }, $defs: { 'a/b': { type: 'number' } } }, [{ a: 1 }], [{ a: 'x' }]);
    table({ type: 'object', properties: { child: { $ref: '#' } }, required: ['id'] }, [{ id: 1, child: { id: 2 } }], [{ id: 1, child: {} }]);
  });

  it('stops on a schema that never ends', () => {
    const self = { $ref: '#/$defs/a' };
    assert.match(checkAnswer(1, { ...self, $defs: { a: self } }), /repeats too deeply/);
    // Only 22 levels deep, but each level checks the next one twice.
    const doubling = Object.fromEntries(Array.from({ length: 22 }, (_, i) => [i, { allOf: Array(2).fill(i ? { $ref: `#/$defs/${i - 1}` } : {}) }]));
    assert.match(checkAnswer(1, { $ref: '#/$defs/21', $defs: doubling }), /repeats too deeply/);
    assert.match(checkAnswer(1, { not: self, $defs: { a: { anyOf: [{ allOf: [self, self] }, { allOf: [self, self] }] } } }), /repeats too deeply/);
  });
});

describe('JSON Schema: evaluator', () => {
  const schema = { type: 'object', required: ['tags'], properties: { tags: { type: 'array', items: { maxLength: 3 } } } };

  it('names the part of the answer that is wrong', () => {
    assert.deepEqual(evaluateJsonSchema(schema, '{"tags":["ok","long"]}'), { pass: false, reason: '$.tags[1]: length 4 > 3' });
    assert.deepEqual(evaluateJsonSchema(schema, '{}'), { pass: false, reason: '$.tags: missing required property' });
    assert.deepEqual(evaluateJsonSchema(schema, '```json\n{}\n```'), { pass: false, reason: 'Output is not raw JSON' });
    assert.deepEqual(evaluateJsonSchema(schema, '{"tags":[]}'), { pass: true, reason: 'Schema valid' });
    assert.deepEqual(runEvaluator({ type: 'json_schema', schema: JSON.stringify(schema) }, '{"tags":["long"]}'), { pass: false, reason: '$.tags[0]: length 4 > 3' });
  });

  it('never passes an answer when the schema cannot be used', () => {
    for (const [broken, reason] of [
      [undefined, /must be an object/], [[], /must be an object/],
      [{ type: 'strng' }, /"strng" is not a JSON Schema type/],
      [{ properties: { a: { pattern: '(' } } }, /pattern "\(" is not valid/],
      [{ items: { $ref: '#/$defs/none' } }, /can't find "#\/\$defs\/none"/],
      [{ $ref: 'https://example.test/schema.json' }, /can't find/],
      [{ anyOf: [{ unevaluatedProperties: false }] }, /can't check "unevaluatedProperties"/],
      [{ properties: { a: 'string' } }, /Every entry in "properties"/],
      [{ enum: 'a' }, /"enum" must be a list/],
    ]) {
      const result = evaluateJsonSchema(broken, '{}');
      assert.equal(result.pass, false);
      assert.match(result.reason, reason);
    }
    assert.equal(runEvaluator({ type: 'json_schema', schema: '{ nope' }, '{}').pass, false);
  });
});
