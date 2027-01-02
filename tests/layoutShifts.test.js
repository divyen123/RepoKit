import assert from 'node:assert/strict';
import test from 'node:test';
import { readShifts, shiftHint, shiftTimeline } from '../src/core/page/layoutShifts.js';

test('filters malformed helper reports and only passes numeric rectangle attributes', () => {
  const rect = { x: 1, y: 2, width: 3, height: 4, className: 'unrelated' };
  const entry = { at: 24, score: .05, width: 100, height: 200, hint: shiftHint(24, []),
    parts: [null, { tag: 'button', before: rect, after: rect }] };
  const events = readShifts([null, {}, entry]);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].parts[0].before, { x: 1, y: 2, width: 3, height: 4 });
});

test('shift hints prefer nearby loads and never attribute stale events', () => {
  const events = [{ at: 25, kind: 'image' }, { at: 109, kind: 'content' }, { at: 111, kind: 'font' }];
  assert.match(shiftHint(10, events).fix, /aspect-ratio/);
  assert.equal(shiftHint(110, events).cause, 'Font loaded');
  assert.equal(shiftHint(1000, events).at, null);
  assert.match(shiftHint(112, [events[1]]).fix, /min-height/);
});

test('timeline orders events, retains unattributed shifts and sorts by displacement', () => {
  const part = (x, y) => ({ before: { x: 2, y: 5 }, after: { x, y } });
  const entries = [{ at: 30, parts: [part(1, 4), part(5, 1)] }, { at: 15, isExpected: true, parts: [] }];
  const timeline = shiftTimeline(entries, false);
  assert.deepEqual(timeline.map((e) => e.position), [50, 100]);
  assert.equal(timeline[1].parts[0].distance, 5);
  assert.equal(timeline[1].parts[0].dy, -4);
  assert.equal(shiftTimeline(entries, true).length, 1);
  assert.equal(entries[0].parts[0].distance, undefined);
  assert.deepEqual(shiftTimeline([], true), []);
});
