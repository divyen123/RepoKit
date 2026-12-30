import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLiveResults, compareAnswers, liveCases, matchingPrompt, promptRecord, recordAnswer } from '../src/core/promptCases.js';
import { evaluateVersionModel, SAMPLE_PROMPT_WORKSPACE } from '../src/core/promptEval.js';

const version = { id: 'v7', label: 'Review', systemPrompt: 'Answer in {{locale}}', userTemplate: 'Review {{ticket}}' };
const item = { id: 'demo', input: { locale: 'en', ticket: 'Hello', unused: 'private' }, expected: 'OK' };
const modelId = 'gpt-6-luna', evaluator = { type: 'exact' };
const score = (cases, prompt = version) => evaluateVersionModel({ cases, version: prompt, modelId, evaluator });

test('matches the selected saved template exactly, including system text, slug and version', () => {
  const saved = { id: 'right', ...promptRecord(version) };
  for (const field of ['systemPrompt', 'userTemplate', 'slug', 'label', 'version']) {
    const wrong = { ...saved, [field]: 'different' };
    assert.equal(matchingPrompt([wrong], version), undefined);
    assert.equal(matchingPrompt([wrong, saved], version), saved);
  }
});

test('sends only referenced variables and expectations and rejects incomplete live runs', () => {
  const local = recordAnswer(item, version, modelId, { text: 'local-only' });
  assert.deepEqual(liveCases([local], ['locale', 'ticket'], evaluator), {
    cases: [{ id: 'demo', variables: { locale: 'en', ticket: 'Hello' }, expected: 'OK' }],
  });
  assert.match(liveCases([item], ['unknown'], evaluator).problem, /unknown/);
  assert.match(liveCases([item], [], { type: 'regex', pattern: '[' }).problem, /regular expression/);
  assert.match(liveCases([{ ...item, expected: ' ' }], [], evaluator).problem, /expected/);
  for (const n of [0, 51]) assert.match(liveCases(Array(n).fill(item), [], evaluator).problem, /50/);
});

test('keeps pending cases out of pass rates and invalidates answers after prompt edits', () => {
  const answered = recordAnswer(item, version, modelId, { text: 'OK', source: 'Pasted' });
  const stats = score([answered, { ...item, id: 'pending' }]);
  assert.deepEqual([stats.passRate, stats.tested, stats.total], [100, 1, 2]);
  assert.equal(compareAnswers(...stats.rows), null);
  assert.equal(score([answered], { ...version, systemPrompt: 'Changed' }).tested, 0);
  assert.deepEqual(score([item], { ...version, systemPrompt: '{{language}}' }).rows[0].missingVariables, ['language']);
  assert.equal(score(SAMPLE_PROMPT_WORKSPACE.cases, { ...SAMPLE_PROMPT_WORKSPACE.versions[1], userTemplate: 'New' }).tested, 0);
});

test('maps live results by case id, respects intervening edits and compares actual token costs', () => {
  const saved = recordAnswer(item, version, modelId, { text: 'No' });
  const result = [{ caseId: 'demo', actual: 'OK', inputTokens: 100, outputTokens: 20, latencyMs: 700, cached: true }];
  const changed = { ...saved, input: { ...item.input, ticket: 'edited' } };
  assert.equal(applyLiveResults([changed], [saved], version, modelId, result)[0], changed);
  const after = score(applyLiveResults([saved], [saved], version, modelId, result)).rows[0];
  const before = score([saved]).rows[0];
  assert.deepEqual([after.pass, after.totalTokens, after.source], [true, 120, 'Cached']);
  assert.equal(compareAnswers(before, after).outcome, 'Improved');
  assert.equal(compareAnswers(after, before).outcome, 'Regressed');
  assert.ok(compareAnswers(before, after).costDelta > 0);
});
