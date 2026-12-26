import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SUITE_ICONS } from '../src/components/suiteIcons.js';
import { DEFAULT_SUITE_ID, getSide, getSuiteById, SIDES, SUITE_IDS, SUITES, suitesOf } from '../src/core/suites.js';

describe('suites registry', () => {
  it('puts every module on one side, with Repository Hub as default', () => {
    assert.equal(DEFAULT_SUITE_ID, 'hub');
    assert.deepEqual(suitesOf('backend').map(({ id }) => id), ['hub', 'prompts', 'env', 'schema', 'outage', 'rehearsal', 'growth']);
    assert.deepEqual(SIDES.flatMap(({ id }) => suitesOf(id)), SUITES);
    assert.equal(new Set(SUITE_IDS).size, SUITES.length);
    for (const { icon } of [...SUITES, ...SIDES]) assert.ok(SUITE_ICONS[icon], icon);
    assert.equal(getSide('frontend').title, 'Frontend');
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
