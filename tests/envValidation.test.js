import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buildEnvMatrix } from '../src/core/envMatrix.js';
import { envRule, matrixIssues, validateEnvironment, validationScript } from '../src/core/envValidation.js';

const make = (key, type, rest) => envRule({ key, type, required: true, ...rest });
test('typed environment rules accept only complete valid inputs', () => {
  for (const [type, good, bad] of [
    ['boolean', 'FALSE', 'yes'], ['integer', '-20', '1.2'], ['number', '1e-2', 'Infinity'],
    ['port', '65535', '65536'], ['url', 'postgresql://localhost/db', '/relative'],
  ]) {
    const check = (x) => validateEnvironment([make('X', type)], 'dev', { X: x });
    assert.deepEqual(check(good), []);
    for (const value of [bad, '   ', '']) assert.equal(check(value).length, 1);
  }
  for (const rule of [{ requires: 'X' }, { allowed: 'not a public label' }]) assert.throws(() => make('X', 'string', rule));
  assert.throws(() => make('API_TOKEN', 'string', { allowed: 'private' }));
});

test('rules use the last definition, exact public choices, dependencies and scope without reporting values', () => {
  const rules = [make('PORT', 'port'), make('MODE', 'string', { allowed: 'dev, prod', requires: 'API_TOKEN', required: false }),
    make('FEATURE', 'boolean', { scope: 'production' })];
  const matrix = buildEnvMatrix({ dev: 'PORT=0\nPORT=3000\nMODE=dev\nAPI_TOKEN=sample-private', production: 'MODE=wrong\nPORT=0' });
  const [dev, prod] = matrixIssues(matrix, rules);
  assert.equal(dev.issues.length, 0);
  assert.equal(prod.issues.length, 4);
  assert.equal(prod.issues[2].reason, 'Requires API_TOKEN');
  assert.doesNotMatch(JSON.stringify([dev, prod]), /sample-private|wrong|3000/);
  assert.deepEqual(validateEnvironment(rules, 'dev', { PORT: '1' }), []);
});

test('CI script checks the supplied environment, omits values and rejects unknown scopes', () => {
  const script = validationScript([{ ...make('DEMO_KEY', 'integer'), value: 'private-value' }], ['ci']);
  assert.doesNotMatch(script, /private-value/);
  const check = (value, scope = 'ci') => spawnSync(process.execPath, ['--input-type=module', '-', scope], { input: script, encoding: 'utf8', env: { DEMO_KEY: value } });
  assert.equal(check('20').status, 0);
  const failure = check('do-not-print');
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /DEMO_KEY/);
  assert.doesNotMatch(failure.stderr, /do-not-print/);
  assert.equal(check('20', 'unknown').status, 2);
});
