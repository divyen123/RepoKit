import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from '@babel/parser';
import { appendAction, MAX_ACTIONS, playwrightTest, startPath, testIssue } from '../src/core/helper/playwright.js';
import { defaultScenario } from '../src/core/helper/scenario.js';

const config = {
  title: '"checkout"\nworks', path: '/checkout', expected: 'Payment failed',
  assertion: 'text', target: '#result', actions: [{ selector: '#pay', method: 'click' }],
};

test('recordings retain selectors and supported actions, never typed values', () => {
  const field = { selector: '#login', method: 'fill', value: 'private', label: 'private' };
  const one = appendAction([], field);
  assert.deepEqual(one, [{ selector: '#login', method: 'fill' }]);
  assert.equal(appendAction(one, field), one);
  assert.equal(appendAction(one, { ...field, method: 'press', key: 'a' }), one);
  assert.equal(appendAction(one, { ...field, method: 'evaluate' }), one);
  const many = Array.from({ length: 100 }, (_, i) => ({ ...field, selector: '#x' + i })).reduce(appendAction, []);
  assert.equal(many.length, MAX_ACTIONS);
});

test('starting paths discard credentials, dynamic ids and query data', () => {
  assert.equal(startPath('https://person:pw@example.test/shop/cart?token=secret#password'), '/shop/cart');
  for (const path of ['/reset/private', '/users/153', '/invite/abc', '/email%40example.test', 'about:srcdoc']) assert.equal(startPath(path), '/');
  for (const path of ['//bad.test', '/\\bad.test', 'https://example.test', '/a?key=z', '/a#b', '']) assert.ok(testIssue({ ...config, path }));
});

test('the exported spec is valid JavaScript and only uses supplied settings and safe actions', () => {
  const actions = [
    { method: 'fill', selector: '#secret', value: 'sensitive' },
    { method: 'selectOption', selector: 'select' },
    { method: 'check', selector: '[data-testid="check"]' },
    { method: 'press', selector: '#field', key: 'Enter' },
    ...config.actions,
  ];
  const code = playwrightTest({ ...config, actions, expected: '"\n); dangerous(); //', html: 'private', scenario: defaultScenario() });
  const tree = parse(code, { sourceType: 'module' });
  assert.equal(tree.program.body.length, 2);
  assert.doesNotMatch(code, /private|sensitive/);
  assert.match(code, /process.env.REPOKIT_INPUT_1/);
  assert.match(code, /\.selectOption\(input2\)/);
  assert.match(code, /\.press\("Enter"\)/);
  assert.match(code, /page\.route[\s\S]*page\.goto\("\/checkout"\)[\s\S]*\.click\(\)[\s\S]*\.toBeVisible\(\)/);
  assert.match(code, /expect\(stepIndex\)/);
  assert.throws(() => playwrightTest({ ...config, actions: [{ method: 'evaluate', selector: '#pay' }] }));
});

test('assertions require a specific expectation and optionally use the marked element', () => {
  assert.ok(testIssue({ ...config, expected: ' ' }));
  assert.ok(testIssue({ ...config, assertion: 'contains', target: '' }));
  assert.match(playwrightTest({ ...config, assertion: 'contains' }), /locator\("#result"\)\).toContainText\("Payment failed"\)/);
  assert.match(playwrightTest({ ...config, actions: [], assertion: 'hidden', expected: '' }), /toBeHidden\(\)/);
  assert.doesNotMatch(playwrightTest(config), /page\.route|stepIndex/);
});
