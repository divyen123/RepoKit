import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_PROMPT_WORKSPACE } from '../src/core/promptEval.js';
import { evaluateFields, fieldRules } from '../src/core/promptFields.js';

const version = { id: 'example' };
const run = (rules, items) => evaluateFields(rules, items.map(([expected, text]) =>
  ({ expected, outputs: { 'example|local': { text } } })), [version], [{ id: 'local' }]);

test('compares models and versions, skips absent or stale recordings and excludes raw answers', () => {
  const { versions, cases } = SAMPLE_PROMPT_WORKSPACE;
  const report = evaluateFields(fieldRules, cases, [...versions, { ...versions[1], systemPrompt: 'edited' }]);
  assert.equal(report.comparisons.length, 9);
  assert.deepEqual(report.comparisons.map((entry) => entry.score), [41.7, null, null, 100, 100, 100, null, null, null]);
  const first = report.comparisons[0];
  assert.deepEqual(first.fields.map((f) => f.accuracy), [33.3, 66.7]);
  assert.deepEqual(first.results[0].checks, ['Invalid JSON', 'Invalid JSON']);
  assert.equal(first.results[1].score, 25);
  assert.doesNotMatch(JSON.stringify(report), /billing|invoice|charged|ticket|summary/i);
});

test('tolerance, exact types, allowed scalars, nested paths and missing fields', () => {
  const rules = [
    { path: 'items.0.score', type: 'number', setting: '0.1', weight: '2' },
    { path: 'ok', type: 'exact', weight: '1' },
    { path: 'tag', type: 'allowed', setting: '[null,1,"low"]', weight: '1' },
    { path: 'timestamp', type: 'ignore' },
  ];
  const expected = '{"items":[{"score":1}],"ok":false}';
  const result = run(rules, [
    [expected, '{"items":[{"score":1.1}],"ok":false,"tag":null}'],
    [expected, '{"items":[{"score":1.2}],"ok":"false","tag":"1"}'],
    ['{}', '{"items":[{"score":1}],"ok":false}'],
  ]).comparisons[0];
  assert.deepEqual(result.results.map((r) => r.score), [100, 0, 0]);
  assert.deepEqual(result.results[1].checks, ['Outside tolerance', 'Mismatch', 'Not allowed']);
  assert.deepEqual(result.results[2].checks, ['Missing expectation', 'Missing expectation', 'Missing field']);
  assert.deepEqual(run([{ path: 'constructor', type: 'exact', weight: 1 }], [['1', '{}']]).comparisons[0].results[0].checks, ['Missing field']);
});

test('invalid rules never produce a passing score', () => {
  for (const bad of [{ type: 'ignore' }, { weight: 0 }, { path: 'a..b' }, { type: 'number', setting: '-1' },
    { type: 'allowed', setting: '[]' }, { type: 'allowed', setting: '[{}]' }]) {
    assert.ok(run([{ ...fieldRules[0], ...bad }], []).error);
  }
  assert.ok(run([fieldRules[0], fieldRules[0]], []).error);
});
