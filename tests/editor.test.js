import assert from 'node:assert/strict';
import test from 'node:test';
import { cssPreview, distances, dragStyle, shiftPosition, snapMove, undoGroup } from '../src/core/page/editor.js';

test('preview edits preserve existing translation, clamp sizing and allow negative margins', () => {
  assert.equal(shiftPosition('50% 3px', -12, 4), 'calc(50% - 12px) 7px');
  const box = { width: 42, height: 32, translate: 'none', 'padding-top': 6, 'margin-left': 2 };
  assert.deepEqual(dragStyle(box, 'resize', 'nw', 50, 5), { width: '1px', height: '27px', translate: '41px 5px' });
  assert.deepEqual(dragStyle(box, 'spacing', 'padding-top', 0, -8), { 'padding-top': '0px' });
  assert.deepEqual(dragStyle(box, 'spacing', 'margin-left', 6, 0), { 'margin-left': '-4px' });
});

test('snapping uses nearest edges and centres within tolerance and measurement ignores overlaps', () => {
  const a = { x: 30, y: 60, w: 50, h: 40 }, b = { x: 100, y: 61, w: 50, h: 40 };
  assert.deepEqual(snapMove(a, [b], 66, 0, 4), { x: 70, y: 1, vertical: 150, horizontal: 101 });
  assert.equal(snapMove(a, [b], 60, 0, 4).x, 60);
  assert.deepEqual(distances(a, b), { x: 20, y: 0 });
});

test('one gesture is one undo group and its CSS follows edit order', () => {
  const before = { id: 1 }, first = { batch: 3, css: '.a', prop: 'width', value: '20px' };
  const next = { batch: 3, css: '.a', prop: 'height', value: '15px' };
  assert.deepEqual(undoGroup([before, first, next]), [[before], [first, next]]);
  assert.deepEqual(undoGroup([before, { id: 2 }]), [[before], [{ id: 2 }]]);
  assert.equal(cssPreview([first, next]), '.a { width: 20px; }\n.a { height: 15px; }');
});
