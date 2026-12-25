import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SUITE_ID, getSuiteById, SUITE_IDS, SUITES } from '../src/core/suites.js';

describe('suites registry', () => {
  it('defines the seven core RepoKit suites with Repository Hub as default', () => {
    assert.equal(DEFAULT_SUITE_ID, 'hub');
    assert.deepEqual(SUITE_IDS, ['hub', 'prompts', 'env', 'schema', 'outage', 'rehearsal', 'growth']);
    assert.equal(SUITES.length, 7);
    assert.equal(getSuiteById('hub').title, 'Repository Hub');
    assert.equal(getSuiteById('env').title, 'Team .env');
    assert.equal(getSuiteById('schema').title, 'Visual Database Schema');
    assert.equal(getSuiteById('prompts').title, 'LLM Prompt Manager');
    assert.equal(getSuiteById('outage').title, 'Outage Lab');
    assert.equal(getSuiteById('rehearsal').title, 'Migration Rehearsal');
    assert.equal(getSuiteById('growth').title, 'Growth Lab');
    assert.equal(getSuiteById('unknown').id, 'hub');
  });
});
