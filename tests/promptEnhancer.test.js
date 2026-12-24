import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enhancePrompt, SAMPLE_VERBOSE_PROMPT } from '../src/core/promptEnhancer.js';

describe('promptEnhancer', () => {
  it('reduces token count on verbose prompts while preserving variables and code spans', () => {
    const res = enhancePrompt(SAMPLE_VERBOSE_PROMPT, { preset: 'balanced' });
    assert.ok(res.enhancedTokens < res.originalTokens, `Expected fewer tokens: ${res.enhancedTokens} vs ${res.originalTokens}`);
    assert.ok(res.savedPercent >= 20, `Expected meaningful savings, got ${res.savedPercent}%`);
    assert.ok(res.enhanced.includes('{{ticket}}'));
    assert.ok(res.enhanced.includes('`customer_id`'));
    assert.deepEqual(res.preservedVars, ['ticket']);
    // Duplicate bullet removed (appears once)
    assert.equal(res.enhanced.match(/Allowed categories are: billing, bug, security, feature/g)?.length, 1);
    assert.ok(!/\bsenior\s+senior\b/i.test(res.enhanced));
    assert.ok(!/^Could you\b/im.test(res.enhanced));
  });

  it('keeps fenced code blocks and URLs untouched during aggressive compression', () => {
    const raw = 'Please kindly review this very simple snippet:\n```js\nconst a = "please do not touch";\n```\nDocs: https://example.com/in-order-to/test';
    const res = enhancePrompt(raw, { preset: 'aggressive' });
    assert.ok(res.enhanced.includes('const a = "please do not touch";'));
    assert.ok(res.enhanced.includes('https://example.com/in-order-to/test'));
    assert.ok(res.savedTokens > 0);
  });

  it('reports zero savings honestly when prompt is already concise', () => {
    const res = enhancePrompt('Return JSON: {"ok":true}', { preset: 'balanced' });
    assert.equal(res.savedTokens, 0);
    assert.equal(res.savedPercent, 0);
  });
});
