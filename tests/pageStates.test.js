import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import { allStates, dataField, starterFor } from '../src/core/page/states.js';
import { emptyPage, element, mainOf, setWords, pageExtras } from '../src/core/page/tree.js';
import { writePage } from '../src/core/page/writePage.js';

test('independent state layouts keep the frame, assets and private undo inputs intact', () => {
  const tree = emptyPage();
  tree.children.unshift(element('header', {}, ['My header']));
  const title = element('h1', {}, ['Results']);
  mainOf(tree).children[0].children.push(title);
  const states = allStates({ success: { tree } });
  const heading = mainOf(states.error).children[0].children[0];
  const changed = setWords(states.error, heading.id, 'No connection');
  assert.notEqual(states.error.children[0].id, tree.children[0].id);
  assert.equal(states.empty.children[0].children[0], 'My header');
  assert.equal(mainOf(changed).children[0].children[0].children[0], 'No connection');
  assert.equal(heading.children[0], 'Something went wrong');
  assert.equal(title.children[0], 'Results');
  const picture = element('img', {}, [], { attachment: { name: 'cover.png', blob: 'x' } });
  mainOf(states.empty).children[0].children.push(picture);
  assert.equal(pageExtras({ children: Object.values(states) }).files.get('cover.png'), 'x');
  assert.notEqual(starterFor(tree, 'success').id, tree.id);
});

test('React state exports bind safe text and retry props, leaving static exports unchanged', () => {
  const tree = emptyPage();
  mainOf(tree).children[0].children.push(element('h1', { 'data-rk-prop': 'title' }, ['<b>{title}</b>']));
  const states = allStates({ success: { tree } });
  const base = { tree, title: 'Orders', path: 'Orders.jsx', format: 'jsx' };
  const code = writePage({ ...base, states });
  assert.equal(parse(code, { sourceType: 'module', plugins: ['jsx'] }).program.body.length, 1);
  assert.equal(code.match(/case "/g).length, 4);
  assert.match(code, /data\?\.\["title"\] \?\? "<b>\{title\}<\/b>"/);
  assert.match(code, /onClick=\{onRetry\}/);
  assert.doesNotMatch(writePage({ ...base, tree: states.error }), /onRetry|data-rk|switch \(state\)/);
  for (const key of ['constructor', 'toString', '__proto__', 'key.x', 'a"b']) assert.equal(dataField(key), false);
});
