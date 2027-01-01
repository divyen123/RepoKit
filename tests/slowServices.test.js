import test from 'node:test';
import assert from 'node:assert/strict';
import { delayedRoutes, initialSlow, slowRequests, slowScenario } from '../src/core/outage/slowServices.js';
import { scenarioError } from '../src/core/helper/scenario.js';

const route = { method: 'GET', path: '/api/cart', outcome: 'works' };

test('delayed service finds only dependent routes, including indirect screens', () => {
  const map = {
    routes: [{ id: 1, address: route.path, method: 'GET', breaks: { cache: { how: 'works' } } }, { id: 2, breaks: {} }],
    requests: [{ routes: [1], screens: ['a'], ends: { reply: [{ screens: ['b', 'a'] }] } }],
    screens: [{ id: 'a', name: 'Cart' }, { id: 'b', name: 'Summary' }],
  };
  assert.deepEqual(delayedRoutes(map, 'cache'), [{ ...route, screens: ['Cart', 'Summary'] }]);
  assert.equal(delayedRoutes(map, 'server').length, 2);
  assert.deepEqual(delayedRoutes(map, 'db'), []);
});

test('retry time accumulates after the screen timeout and transfer caps the visible delay', () => {
  const result = slowRequests(initialSlow, route);
  assert.equal(result.count, 24);
  assert.equal(result.timeouts, 8);
  assert.equal(result.longest, 15500);
  assert.equal(result.runs[0].visible, 12000);
  const plan = slowScenario(route, result);
  assert.equal(scenarioError(plan), '');
  assert.deepEqual(plan.steps[0], { answer: 'offline', delay: 10000, retry: 0 });
  assert.equal(slowScenario({ ...route, path: '/:id' }, result).path, '');
  assert.equal(slowScenario({ ...route, method: 'HEAD' }, result), null);
});

test('intermittent failures count every attempt, retries can recover or trigger route fallback', () => {
  const options = { ...initialSlow, delay: '100', every: '2' };
  const result = slowRequests(options, route);
  assert.equal(result.count, 15);
  assert.equal(result.runs[1].elapsed, 450);
  assert.deepEqual(result.runs[1].attempts.map((a) => a.status), ['Failure', 'Success']);
  for (const [outcome, label, answer] of [['hidden', 'Hidden failure', '500'], ['works', 'Fallback', 'pass'], ['crash', 'No response', 'offline']]) {
    const runs = slowRequests({ ...options, retries: '0' }, { ...route, outcome });
    assert.equal(runs.runs[1].outcome, label);
    assert.equal(slowScenario(route, runs).steps[1].answer, answer);
  }
  assert.equal(slowRequests({ ...options, timeout: '100' }, route).runs[0].outcome, 'Fallback');
  assert.equal(slowRequests({ ...options, deadline: '100' }, route).timeouts, 8);
  for (const retries of ['', '6', '-1', '1.5']) assert.ok(slowRequests({ ...options, retries }, route).error);
});
