import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODEL_CATALOG } from '../../../src/core/promptEval.js';
import { secretAad } from '../src/routes/envRoutes.js';
import {
  buildEvalCacheKey,
  evaluateOutput,
  llmKeyAad,
  PRICING_PER_1M,
  readAnswer,
  renderCase,
  renderTemplate,
  runWithConcurrency,
} from '../src/routes/promptRoutes.js';
import { dbConnAad, validateReadOnlySql } from '../src/routes/schemaRoutes.js';

describe('Phase 3 route guards and helpers', () => {
  it('binds distinct AAD strings across env secrets, db connections, and LLM keys', () => {
    assert.notEqual(
      secretAad('p1', 'production', 'API_KEY'),
      secretAad('p1', 'staging', 'API_KEY'),
    );
    assert.notEqual(dbConnAad('p1', 'primary'), llmKeyAad('p1', 'openai'));
  });

  it('allows single read-only SQL queries and blocks writes or multi-statements', () => {
    assert.equal(validateReadOnlySql('SELECT * FROM users;').ok, true);
    assert.equal(validateReadOnlySql('WITH c AS (SELECT 1) SELECT * FROM c').ok, true);
    assert.equal(validateReadOnlySql('DELETE FROM users').ok, false);
    assert.equal(validateReadOnlySql('DROP TABLE users').ok, false);
    assert.equal(validateReadOnlySql('SELECT 1; DROP TABLE users').ok, false);
    assert.equal(validateReadOnlySql('-- comment only').ok, false);
  });

  it('computes deterministic eval cache keys, renders templates, and respects concurrency limit', async () => {
    const k1 = buildEvalCacheKey({ provider: 'openai', model: 'gpt-6-luna', systemPrompt: 's', userPrompt: 'u' });
    const k2 = buildEvalCacheKey({ provider: 'openai', model: 'gpt-6-luna', systemPrompt: 's', userPrompt: 'u' });
    const k3 = buildEvalCacheKey({ provider: 'openai', model: 'gpt-6-luna', systemPrompt: 's', userPrompt: 'u2' });
    assert.equal(k1, k2);
    assert.notEqual(k1, k3);
    assert.equal(renderTemplate('Hi {{name}}', { name: 'Ada' }), 'Hi Ada');
    const template = { systemPrompt: 'Respond in {{language}}', userTemplate: 'Hello {{name}}' };
    const rendered = renderCase(template, { language: 'English', name: 'Ada' });
    assert.deepEqual(rendered, { systemPrompt: 'Respond in English', userPrompt: 'Hello Ada' });
    const keyOf = (inputs) => buildEvalCacheKey({ provider: 'openai', model: 'gpt-6-luna', ...inputs });
    assert.notEqual(keyOf(rendered), keyOf(renderCase(template, { language: 'Italian', name: 'Ada' })));

    assert.equal(evaluateOutput({ type: 'json_valid' }, '{"a":1}', '').pass, true);
    assert.equal(evaluateOutput({ type: 'json_schema', schema: { required: ['a'] } }, '{}', '').pass, false);
    assert.equal(evaluateOutput({ type: 'regex', pattern: 'ok' }, 'status ok', '').pass, true);

    let active = 0;
    let peak = 0;
    const out = await runWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (item) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      return item * 2;
    });
    assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
    assert.ok(peak <= 2);
  });

  it('prices the same models, at the same rates, as the app offers', () => {
    const offered = MODEL_CATALOG.map((m) => [m.id, { input: m.inputPer1M, output: m.outputPer1M }]);
    assert.deepEqual(PRICING_PER_1M, Object.fromEntries(offered));
  });

  it('reads the whole answer and leaves out the thinking', () => {
    const answer = [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }];
    assert.equal(readAnswer([{ type: 'thinking', thinking: 'hm' }, ...answer]), '{"a":1}'); // Claude
    assert.equal(readAnswer([{ text: 'hm', thought: true }, ...answer]), '{"a":1}'); // Gemini
    assert.equal(readAnswer([]), '');
    assert.equal(readAnswer(undefined), '');
  });
});
