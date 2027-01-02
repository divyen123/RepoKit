import assert from 'node:assert/strict';
import test from 'node:test';
import { initialRange, scanRange, breakpointCollector, breakpointReport } from '../src/core/page/breakpoints.js';

test('profiles calculate the entire inclusive range and the actual visible height', () => {
  const keys = initialRange('keyboard');
  assert.equal(scanRange(keys).visibleHeight, 544);
  assert.equal(scanRange(keys).count, 161);
  assert.equal(scanRange(initialRange('short')).visibleHeight, 480);
  assert.ok(scanRange({ ...initialRange('landscape'), start: 320 }).error);
  for (const changes of [{ start: '' }, { start: 481 }, { end: 2561 }, { height: 285.5 }, { keyboard: 750 }])
    assert.ok(scanRange({ ...keys, ...changes }).error);
});

test('finds isolated failures and separates ranges across even a single healthy pixel', () => {
  const range = { start: 310, end: 315 }, scan = breakpointCollector(range);
  const row = { name: 'private-text', id: '8', kind: 'past', selector: '.card', by: 2 };
  scan.record(310, [row, row]); scan.record(311, [{ ...row, by: 17 }]);
  scan.record(312, []); scan.record(313, [row]); scan.record(315, [row]);
  const results = scan.results();
  assert.deepEqual(results.map((r) => [r.start, r.end, r.maxPixels]), [[310,311,17],[313,313,2],[315,315,2]]);
  assert.match(results[1].query, /min-width: 313px.*max-width: 313px/);
  assert.equal(results[2].toEdge, true);
  assert.doesNotMatch(JSON.stringify(breakpointReport(range, results, 'Original')), /private-text/);
});

test('distinguishes kinds on the same element and avoids spurious full-range breakpoints', () => {
  const scan = breakpointCollector({ start: 320, end: 320 });
  scan.record(320, ['bars', 'label', 'cropped'].map((kind) => ({ id: '1', kind, by: 1 })));
  assert.equal(scan.results().length, 3);
  assert.ok(scan.results().every((r) => r.query === null));
});
