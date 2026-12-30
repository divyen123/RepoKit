import test from 'node:test';
import assert from 'node:assert/strict';
import { gridColumns, shrinkOptions, stretchOptions } from '../src/core/page/layoutRules.js';

test('flex shrink only addresses horizontal sizing in a row', () => {
  const row = { grid: false, row: true, shrink: '0', minWidth: 'auto', whiteSpace: 'nowrap' };
  assert.deepEqual(shrinkOptions(row).map(({ prop }) => prop), ['flex-shrink', 'min-width', 'white-space', 'overflow-wrap']);
  assert.equal(shrinkOptions({ ...row, row: false })[0].prop, 'min-width');
  assert.equal(shrinkOptions({ ...row, grid: true, minWidth: '0px' })[0].prop, 'white-space');
});

test('only offers equal flexible tracks for an explicit set of equal pixel widths', () => {
  assert.equal(gridColumns('180px 180px'), 'repeat(2, minmax(0, 1fr))');
  assert.equal(gridColumns('repeat(3, 164.5px)'), 'repeat(3, minmax(0, 1fr))');
  for (const tracks of ['128px 1fr', '320px', 'repeat(auto-fit, minmax(0, 1fr))', '120px 150px', 'none']) {
    assert.equal(gridColumns(tracks), null, tracks);
  }
});

test('checks the correct axis for flex growth, cross-axis stretch and grid self-alignment', () => {
  const axes = (options) => stretchOptions(options).map(({ prop, axis }) => [prop, axis]);
  const flex = { grow: '1', row: true, align: 'stretch' };
  assert.deepEqual(axes(flex), [['flex-grow', 'width'], ['align-self', 'height']]);
  assert.deepEqual(axes({ ...flex, row: false }), [['flex-grow', 'height'], ['align-self', 'width']]);
  assert.deepEqual(axes({ grid: true, justify: 'normal', align: 'start' }), [['justify-self', 'width']]);
  assert.deepEqual(axes({ grid: true, justify: 'center', align: 'center' }), []);
});
