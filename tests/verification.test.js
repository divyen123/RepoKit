import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import { playwrightTest, testIssue } from '../src/core/helper/playwright.js';
import { readTestResults, verification, verificationReport } from '../src/core/helper/verification.js';

const report = (statuses, projectName = 'Chrome') => JSON.stringify({ suites: [{ title: 'regression.spec.js', suites: [{ title: 'Payment',
  specs: [{ title: 'Checkout', tests: [{ projectName, results: statuses.map((status) => ({ status, duration: 30,
    steps: status === 'failed' ? [{ title: 'Action 2', error: {}, steps: [{ title: 'Nested', error: { message: 'Expected: done\nReceived: stalled\ntoken=private' } }] }] : [] })) }] }] }] }] });
const row = (...args) => readTestResults(report(...args))[0];

test('only matches real regressions across the same test and project', () => {
  const fail = row(['failed']), pass = row(['passed']);
  assert.equal(verification(fail), 'Reproduced');
  assert.equal(verification(fail, null, true), 'Fixed · awaiting test');
  assert.equal(verification(fail, pass), 'Verified');
  assert.equal(verification(fail, row(['passed'], 'Other')), 'Different tests');
  assert.equal(verification(row(['failed'], 'token=one'), row(['passed'], 'token=two')), 'Different tests');
  assert.equal(verification(fail, fail), 'Still failing');
  assert.equal(verification(pass, pass), 'Review');
  for (const statuses of [['failed', 'passed'], ['skipped'], ['interrupted'], [], ['timedOut']]) assert.equal(verification(fail, row(statuses)), 'Review');
  assert.throws(() => readTestResults('invalid'));
  assert.throws(() => readTestResults('{"suites":[]}'));
});

test('shows the deepest failed step, masks secrets and excludes failure details from downloads', () => {
  const fail = row(['failed']), [attempt] = fail.attempts;
  assert.deepEqual([attempt.position, attempt.step, attempt.expected, attempt.actual], ['1.1', 'Nested', 'done', 'stalled']);
  assert.doesNotMatch(attempt.message, /private/);
  assert.doesNotMatch(JSON.stringify(verificationReport(fail, row(['passed']))), /done|stalled|private|token/);
});

test('places named checks in sequence without leaking action values', () => {
  const config = { title: 'Demo', path: '/', actions: [{ selector: 'button', method: 'click', value: 'private' }], assertion: 'text', expected: 'Finished',
    checkpoints: [{ after: 1, assertion: 'text', expected: 'Saved' }, { after: 0, assertion: 'visible', target: 'h1' }] };
  const code = playwrightTest(config);
  parse(code, { sourceType: 'module' });
  assert.match(code, /Check 2 after navigation[\s\S]*Action 1 · click[\s\S]*Check 1 after action 1[\s\S]*Final check/);
  assert.doesNotMatch(code, /private/);
  assert.ok(testIssue({ ...config, checkpoints: [{ after: 2 }] }));
});
