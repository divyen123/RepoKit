import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { byStrength, reasonFor, specificity, splitList } from '../src/core/page/cascade.js';
import { buildPatch } from '../src/core/page/patch.js';

describe('which style rule wins', () => {
  it('counts how exact a selector is', () => {
    const cases = { '*': '0,0,0', 'li a': '0,0,2', '.btn.btn-danger': '0,2,0', '#top nav > a:hover': '1,1,2', 'a[href*="x,y"]::before': '0,1,2', ':is(.a, #b) p': '1,0,1', ':where(.a .b) p': '0,0,1', 'li:nth-child(2n + 1 of .on)': '0,2,1', '.md\\:p-4': '0,1,0', 'p:not(.a.b)': '0,2,1' };
    for (const [selector, wanted] of Object.entries(cases)) assert.equal(specificity(selector).join(), wanted, selector);
    assert.deepEqual(splitList('a, :is(b, c), d[x="1,2"]'), ['a', ':is(b, c)', 'd[x="1,2"]']);
  });
  it('orders rules the way a browser does', () => {
    const order = ['base', 'utilities'], rule = (own, more = {}) => ({ type: 'rule', own, layer: '', sheet: 'a.css', important: false, exact: specificity(own), index: 0, ...more });
    const last = (...list) => list.sort(byStrength(order)).at(-1).own;
    assert.equal(last(rule('.b', { index: 1 }), rule('.a')), '.b');
    assert.equal(last(rule('#x', { layer: 'base' }), rule('.a', { layer: 'utilities' })), '.a');
    assert.equal(last(rule('.a', { layer: 'utilities' }), rule('b')), 'b');
    assert.equal(last(rule('.a', { layer: 'base', important: true }), rule('.b', { layer: 'utilities', important: true }), rule('.c', { important: true })), '.a');
  });
  it('says why in one sentence', () => {
    const rule = (own, more = {}) => ({ type: 'rule', own, layer: '', sheet: 'a.css', important: false, exact: specificity(own), ...more });
    assert.equal(reasonFor(rule('.btn'), rule('.h-8', { layer: 'utilities' })).text, 'It is in the layer “utilities”. Styles outside of a layer always win.');
    assert.equal(reasonFor(rule('.card .btn'), rule('.btn')).text, '.card .btn is more exact: 2 classes against 1 class.');
    assert.equal(reasonFor(rule('.btn'), rule('.red')).text, 'Both are equally exact, and .btn comes later in the same file.');
    assert.equal(reasonFor(rule('.a', { important: true }), { ...rule('.b'), type: 'inline' }).kind, 'important');
  });
  it('writes a more exact selector into the file', () => {
    const files = { 'a.css': { content: '/* red */\n.red,\n.warn { color: red; }\n\n.red { color: red; }\n.btn { color: blue; }\n' } };
    const change = { kind: 'rule', selector: '.red', sheet: 'a.css', prop: 'selector', value: '.btn.red', isRename: true, label: 'x', was: '.red' };
    assert.equal(buildPatch(files, [change]).files[0].after, '/* red */\n.red,\n.warn { color: red; }\n\n.btn.red { color: red; }\n.btn { color: blue; }\n');
  });
});
