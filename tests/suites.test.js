import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SUITE_ID, getSuiteById, SUITE_IDS, SUITES } from '../src/core/suites.js';

describe('suites registry', () => {
  it('defines the four core RepoKit suites with Repository Hub as default', () => {
    assert.equal(DEFAULT_SUITE_ID, 'hub');
    assert.deepEqual(SUITE_IDS, ['hub', 'prompts', 'env', 'schema']);
    assert.equal(SUITES.length, 4);
    assert.equal(getSuiteById('hub').title, 'Repository Hub');
    assert.equal(getSuiteById('env').title, 'Team .env');
    assert.equal(getSuiteById('schema').title, 'Visual Database Schema');
    assert.equal(getSuiteById('prompts').title, 'LLM Prompt Manager');
    assert.equal(getSuiteById('unknown').id, 'hub');
  });
});
