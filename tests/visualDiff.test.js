import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePixels, allowedSize, rectangle } from '../src/core/page/visualDiff.js';

function shot(width, height, edits = []) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y, value, channel = 0] of edits) data[(y * width + x) * 4 + channel] = value;
  return { width, height, data };
}

test('pixel tolerances include alpha and group adjacent tiles without joining distant changes', () => {
  const before = shot(70, 2), after = shot(70, 2, [[15, 0, 21], [16, 1, 25, 3], [24, 1, 20], [69, 0, 22]]);
  const { report, mask } = comparePixels(before, after, { threshold: 20, budget: 2 });
  assert.equal(report.changed, 3);
  assert.equal(report.passed, false);
  assert.equal(mask[15], 1);
  assert.deepEqual(report.regions, [{ x: 15, y: 0, width: 2, height: 2, pixels: 2 }, { x: 69, y: 0, width: 1, height: 1, pixels: 1 }]);
  assert.equal(comparePixels(after, after).report.changed, 0);
  assert.doesNotMatch(JSON.stringify(report), /data|mask/);
});

test('reversed rectangles, clipped overlap and empty comparisons', () => {
  const rect = rectangle({ x: 2, y: 2 }, { x: 0, y: 0 });
  const before = shot(3, 2), after = shot(3, 2, [[0, 0, 250], [2, 0, 16]]);
  const ignore = [rect, { x: 1, y: 1, width: 10, height: 20 }];
  const { report } = comparePixels(before, after, { ignore });
  assert.equal(report.ignored, 5);
  assert.equal(report.percent, 100);
  assert.ok(comparePixels(before, after, { ignore: [...ignore, { x: 2, y: 0, width: 1, height: 1 }] }).error);
});

test('count the union of different image sizes at native resolution, never stretch', () => {
  const { report } = comparePixels(shot(3, 2), shot(2, 3), { budget: 50, threshold: 255 });
  assert.equal(report.compared, 8);
  assert.equal(report.changed, 4);
  assert.equal(report.passed, true);
  assert.ok(comparePixels(shot(1, 8192), shot(8192, 1)).error);
  assert.ok(comparePixels(shot(1, 1), shot(1, 1), { budget: -1 }).error);
  assert.equal(allowedSize(0, 200), false);
});
