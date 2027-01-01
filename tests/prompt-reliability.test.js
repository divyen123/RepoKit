import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promptRecord } from '../src/core/promptCases.js';
import { trialPlan, runTrials, summarizeTrials } from '../src/core/promptReliability.js';
import { quoteSample } from '../src/core/sampleCost.js';
import { createRequestLog } from '../src/core/requestLog.js';

const versions = [{ id: 'v2', label: 'New', systemPrompt: 'Use {{a}}', userTemplate: 'Say {{b}}' },
  { id: 'v1', label: 'Old', systemPrompt: '', userTemplate: 'Say {{a}}' }];
const saved = versions.map((v) => ({ ...promptRecord(v), id: 'saved-' + v.id }));
const item = { id: 'case-1', input: { a: 'one', b: 'two', secret: 'unused' }, expected: 'answer' };
const modelId = 'gpt-6-luna', evaluator = { type: 'exact' };
const plan = (options) => trialPlan({ versions, saved, item, modelId, evaluator, budget: '0.10', repeats: 2, ...options });
const sample = { text: 'answer', latencyMs: 10, costMicros: 10 };
const execute = (options, send) => runTrials(options, send, () => false, () => {});

test('only relevant inputs for exact saved versions go to fresh trials in alternating order', async () => {
  const sent = [];
  const result = await execute(plan(), (body) => { sent.push(body); return { sample }; });
  assert.deepEqual(sent.map((b) => b.promptId), ['saved-v2', 'saved-v1', 'saved-v2', 'saved-v1']);
  assert.deepEqual(sent[0].variables, { a: 'one', b: 'two' });
  assert.deepEqual(sent[1].variables, { a: 'one' });
  assert.equal(result.rows.length, 4);
  assert.doesNotMatch(JSON.stringify(sent), /unused|answer|Say/);
  const log = createRequestLog();
  log.start({ method: 'POST', path: '/api/projects/p/evals/sample', body: sent[0] })('ok', { sample });
  assert.equal(log.read()[0].beyond, 'OpenAI');
  assert.doesNotMatch(JSON.stringify(log.read()), /one|two|answer/);
});

test('checks the entire budget and both versions before sending the first request', async () => {
  const full = plan().reserve;
  assert.equal(plan({ budget: full / 1e6 }).blocked, '');
  let count = 0;
  for (const options of [{ budget: (full - 1) / 1e6 }, { budget: 'NaN' }, { repeats: 1 }, { repeats: 11 },
    { item: { ...item, input: { b: 'missing a' } } }, { evaluator: { type: 'json_schema', schema: 'bad' } },
    { modelId: 'unknown' }, { saved: [saved[0], { ...saved[1], userTemplate: 'edited' }] }]) {
    const result = await execute(plan(options), () => { count++; return { sample }; });
    assert.ok(result.error);
  }
  assert.equal(count, 0);
  assert.ok(quoteSample(versions[1], modelId, { a: '🚲'.repeat(20_000) }).problem);
});

test('stop, failed calls, cached answers and unknown or excessive usage prevent further spending', async () => {
  let stop = false;
  const stopped = await runTrials(plan(), () => ({ sample }), () => stop, () => { stop = true; });
  assert.ok(stopped.stopped);
  assert.equal(stopped.rows.length, 1);
  for (const response of [null, { sample: { ...sample, cached: true } }, { sample: { text: 'one' } }, { sample: { ...sample, costMicros: 50_000 } }]) {
    let calls = 0;
    const result = await execute(plan(), () => { calls++; if (!response) throw new Error('private detail'); return response; });
    assert.equal(calls, 1);
    assert.ok(result.error);
    assert.doesNotMatch(result.error, /private detail/);
  }
});

test('agreement, success and empty answers remain separate and raw responses stay out of metrics', () => {
  const rows = ['answer', ' answer ', 'wrong', ''].map((text) => ({ id: 'v2', ...sample, text }));
  rows.push({ id: 'v1', text: 'wrong' });
  const stats = summarizeTrials(rows, ['v2', 'v1'], evaluator, item.expected);
  assert.deepEqual(stats[0], { id: 'v2', total: 4, passed: 2, outcomes: [true, true, false, false], distinct: 2, passRate: 50, agreement: 50, costMicros: 40, latencyMs: 10 });
  assert.equal(stats[1].agreement, null);
  assert.doesNotMatch(JSON.stringify(stats), /answer|wrong/);
  const [stable] = summarizeTrials([rows[4], rows[4]], ['v1'], evaluator, item.expected);
  assert.equal(stable.agreement, 100);
  assert.equal(stable.passRate, 0);
});
