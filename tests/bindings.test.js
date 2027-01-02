import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '@babel/parser';
import { bindingStarter, demoData, parseSample, pathsOf } from '../src/core/page/bindingData.js';
import { previewBindings, writeBoundPage } from '../src/core/page/boundPage.js';
import { element, emptyPage, mainOf, section, toHtml } from '../src/core/page/tree.js';

const sample = parseSample(demoData);
function example() {
  const tree = emptyPage();
  mainOf(tree).children = ['cards', 'table', 'form'].map((kind) => bindingStarter(kind, 'products', sample.shape));
  return tree;
}
const codeOf = (tree, typed, source = sample) => writeBoundPage({ tree, typed, title: 'Product Grid', path: 'ProductGrid.tsx', sample: source });

test('infers nested props without exporting sample values and generates parseable JSX and TSX', () => {
  const tree = example();
  for (const typed of [true, false]) {
    const { code } = codeOf(tree, typed);
    parse(code, { sourceType: 'module', plugins: typed ? ['jsx', 'typescript'] : ['jsx'] });
    assert.equal(code.includes('interface ProductGridProps'), typed);
    assert.doesNotMatch(code, /Keyboard|Mouse|Add mouse/);
    assert.match(code, /item\?\.\["details"\]\?\.\["label"\]/);
    assert.match(code, /props\.onSelectItem\?\.\(item/);
    assert.match(code, /form\.reportValidity\(\)/);
  }
  const html = toHtml(previewBindings(tree, sample).preview);
  assert.equal(html.match(/<article /g).length, 2);
  assert.equal(html.match(/<tr /g).length, 3);
  assert.match(html, /required/);
});

test('conditionals, images and labels follow the record scope and keep untrusted sample text inert', () => {
  const data = parseSample('[{"active":true,"photo":"https://example.test/test.png","title":"<script>alert(1)</script>"},{"active":false}]');
  const tree = emptyPage();
  const image = element('img', {}, [], { binding: { src: 'photo' } });
  const title = element('button', {}, ['Name'], { binding: { text: 'title' } });
  mainOf(tree).children = [section([image, title], { binding: { repeat: 'items', show: 'active' } })];
  const html = toHtml(previewBindings(tree, data).preview);
  assert.equal(html.match(/<button /g).length, 1);
  assert.doesNotMatch(html, /<script>|example\.test/);
  assert.match(html, /&lt;script/);
  const { code } = codeOf(tree, true, data);
  parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  assert.match(code, /Boolean\(item/);
  assert.match(code, /"photo"\?: string/);
});

test('rejects stale mappings, invalid callback names and oversized JSON', () => {
  const tree = example();
  const item = mainOf(tree).children[0].children[0];
  item.children.at(-1).binding.callback = 'onClick;bad()';
  assert.match(codeOf(tree, false).error, /callback/);
  item.binding.repeat = 'missing';
  assert.match(previewBindings(tree, sample).error, /Missing array/);
  for (const value of ['{', 'null', '{"bad.path":0}', '[' + ' '.repeat(512000) + ']']) assert.ok(parseSample(value).error);
  assert.deepEqual(pathsOf(parseSample('{"result":{"items":[]}}').shape, true), ['result.items']);
});
