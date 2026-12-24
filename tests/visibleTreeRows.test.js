import test from 'node:test';
import assert from 'node:assert/strict';
import { getVisibleTreeRows } from '../src/core/visibleTreeRows.js';

test('visible rows preserve order, depth and parents across expanded folders', () => {
  const tree = [
    { type: 'folder', path: 'src', children: [
      { type: 'folder', path: 'src/lib', children: [{ type: 'file', path: 'src/lib/a.js' }] },
      { type: 'file', path: 'src/main.js' },
    ] },
    { type: 'file', path: 'README.md' },
  ];
  const rows = getVisibleTreeRows(tree, new Set(['src', 'src/lib']));
  assert.deepEqual(rows.map(({ node, depth, parentPath }) => [node.path, depth, parentPath]), [
    ['src', 0, null], ['src/lib', 1, 'src'], ['src/lib/a.js', 2, 'src/lib'],
    ['src/main.js', 1, 'src'], ['README.md', 0, null],
  ]);
  assert.equal(getVisibleTreeRows(tree, new Set()).length, 2);
});

test('large expanded folders retain every row', () => {
  const children = Array.from({ length: 15000 }, (_, index) => ({ type: 'file', path: `src/${index}.js` }));
  const rows = getVisibleTreeRows([{ type: 'folder', path: 'src', children }], new Set(['src']));
  assert.equal(rows.length, 15001);
  assert.equal(rows.at(-1).parentPath, 'src');
});
