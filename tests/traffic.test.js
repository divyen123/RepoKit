import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateTraffic, validRate } from '../src/core/growth/traffic.js';

const costs = [{ id: 'one', name: 'GET /orders', base: 1000, current: 10 }, { id: 'two', name: 'GET /items', base: 100, current: 100 }];
test('traffic uses the rate of each route and weights savings by actual volume', () => {
  const result = simulateTraffic(costs, new Map([['one', 10], ['two', 100]]));
  assert.equal(result.before, 20000);
  assert.equal(result.after, 10100);
  assert.equal(result.saved, 9900);
  assert.equal(result.percent, 49.5);
  assert.equal(result.requests, 110);
  assert.equal(result.endpoints[0].after, 100);
  assert.equal(simulateTraffic(costs, new Map()).requests, 2);
});

test('zero traffic, negative savings and fractional estimates are handled without early rounding', () => {
  const idle = simulateTraffic(costs, new Map([['one', 0], ['two', 0]]));
  assert.equal(idle.percent, null);
  assert.equal(idle.before, 0);
  const increased = simulateTraffic([{ id: 'x', base: 1.2, current: 1.5 }], new Map([['x', 10]]));
  assert.equal(increased.saved, -3);
  assert.equal(increased.percent, -25);
  for (const rate of [-1, 0.1, Infinity, '', 1000001, 'later']) {
    assert.equal(validRate(rate), false);
    assert.throws(() => simulateTraffic(costs, new Map([['one', rate]])));
  }
});
