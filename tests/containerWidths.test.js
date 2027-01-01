import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widthTransitions } from '../src/core/page/containerWidths.js';

test('isolates both overflow directions within a pixel and tests interval edges', () => {
  assert.deepEqual(widthTransitions((width) => width < 357 || width >= 681 || width === 1200),
    [{ width: 357, overflow: false }, { width: 681, overflow: true }]);
  assert.deepEqual(widthTransitions((width) => width === 120 || width === 1200),
    [{ width: 121, overflow: false }, { width: 1200, overflow: true }]);
});
test('no sampled transition gives an empty list, including continuous overflow', () => {
  assert.deepEqual(widthTransitions(() => true), []);
  assert.deepEqual(widthTransitions(() => false), []);
});
