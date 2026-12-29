import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classFor, loudClass, tailwindOf } from '../src/core/page/classes.js';
import { cssRules, editRule, plainSelector } from '../src/core/page/cssSource.js';
import { readDelivery } from '../src/core/page/delivery.js';
import { applyCuts, linkedFile, matchFile, readPlace } from '../src/core/page/files.js';
import { htmlPages, markHtml, readHtmlPage, startTags } from '../src/core/page/html.js';
import { buildPatch } from '../src/core/page/patch.js';
import { originalPlace } from '../src/core/page/sourceMap.js';

const patched = (files, ...changes) => { const patch = buildPatch(files, changes); return { ...Object.fromEntries(patch.files.map(({ path, after }) => [path, after])), left: patch.left.map(({ reason }) => reason) }; };

describe('reading a plain HTML page', () => {
  const files = {
    'index.html': { content: '<!doctype html>\n<html><head><title>Shop</title><link rel="stylesheet" href="css/main.css"><link rel=stylesheet href="https://fonts.example/x.css"></head>\n<body>\n  <h1 title="a > b">Hi</h1><img src="logo.svg"><img src="photo.png">\n</body></html>' },
    'css/main.css': { content: '@import "./base.css" layer(base);\nh1 { background: url(../logo.svg) }' },
    'css/base.css': { content: 'body { margin: 0 }' },
    'logo.svg': { content: '<svg/>' },
    'pages/deep/index.html': { content: '<div id="root"></div><script src="app.js"></script>' },
  };
  it('marks every tag with its place, and leaves comments and scripts alone', () => {
    const html = '<p>\n  <!-- <b> --><b class=x>1</b></p><script>if (a<b) {}</script>';
    assert.equal(markHtml(html, 'a.html'), '<p data-rk-src="a.html:1:1">\n  <!-- <b> --><b data-rk-src="a.html:2:15" class=x>1</b></p><script>if (a<b) {}</script>');
    assert.deepEqual(startTags(html).map(({ name }) => name), ['p', 'b', 'script']);
  });
  it('puts linked styles and SVG pictures into the page, and names what is missing', () => {
    const page = readHtmlPage(files, 'index.html');
    assert.match(page.html, /<style data-rk-sheet="css\/main\.css">@layer base\{body \{ margin: 0 \}\}\nh1 \{ background: url\("data:image\/svg\+xml,%3Csvg%2F%3E"\) \}<\/style>/);
    assert.match(page.html, /<h1 data-rk-src="index\.html:4:3" title="a > b">/);
    assert.deepEqual([page.title, page.missing, page.isScripted], ['Shop', ['https://fonts.example/x.css', 'photo.png'], false]);
  });
  it('lists the pages, and says when a script draws one', () => {
    assert.deepEqual(htmlPages(Object.keys(files)), ['index.html', 'pages/deep/index.html']);
    assert.equal(readHtmlPage(files, 'pages/deep/index.html').isScripted, true);
  });
  it('finds linked files', () => {
    assert.equal(linkedFile({ 'public/a.css': 'x' }, 'index.html', '/a.css?v=1'), 'public/a.css');
    assert.equal(linkedFile({ 'a.css': 'x' }, 'index.html', 'https://x.test/a.css'), null);
  });
});

describe('putting new text over old', () => {
  it('takes changes in any order, also two at the same place', () => {
    assert.equal(applyCuts('abcdef', [[4, 5, 'E'], [0, 1, 'A'], [2, 2, '-']]), 'Ab-cdEf');
    assert.equal(applyCuts('ab', [[1, 1, 'x'], [1, 2, 'B']]), 'axB');
    assert.equal(applyCuts('ab', []), 'ab');
  });
});

describe('tracing a page back to the code', () => {
  it('matches the names that build tools use', () => {
    const paths = ['src/App.jsx', 'src/ui/App.jsx', 'src/Card.tsx'];
    assert.equal(matchFile(paths, '/src/App.jsx?t=12'), 'src/App.jsx');
    assert.equal(matchFile(paths, 'D:\\work\\shop\\src\\ui\\App.jsx'), 'src/ui/App.jsx');
    assert.equal(matchFile(paths, 'webpack-internal:///./src/Card.tsx'), 'src/Card.tsx');
    assert.equal(matchFile(['web/src/Card.tsx', 'web/src/App.jsx'], '/src/Card.tsx'), 'web/src/Card.tsx');
    assert.equal(matchFile(['a/x.js', 'b/x.js'], 'x.js'), null, 'two files fit equally well');
    assert.deepEqual(readPlace('D:/a/App.jsx:12:5'), { file: 'D:/a/App.jsx', line: 12, column: 5 });
    assert.deepEqual(readPlace('src/App.vue'), { file: 'src/App.vue', line: 0, column: 0 });
  });
  it('reads source maps, also those made of sections', () => {
    const map = { sources: ['App.jsx'], mappings: 'AAAA;AACA,IAAI,CAAC' };
    assert.deepEqual(originalPlace(map, 2, 5), { file: 'App.jsx', line: 2, column: 5 });
    assert.deepEqual(originalPlace(map, 2, 6), { file: 'App.jsx', line: 2, column: 6 });
    assert.deepEqual(originalPlace({ sections: [{ offset: { line: 10, column: 0 }, map }] }, 12, 5), { file: 'App.jsx', line: 2, column: 5 });
    assert.equal(originalPlace(map, 9, 1), null);
  });
  it('checks what the bookmark sends', () => {
    const page = readDelivery({ html: '<p data-rk-at="0">a</p><p data-rk-at="1">b</p><p data-rk-at="9">c</p>', frames: [['http://localhost:5173/src/App.jsx?t=1', 2, 5], ['http://localhost:5173/src/B.jsx', 3, 1]], maps: { 'http://localhost:5173/src/App.jsx?t=1': { sources: ['App.jsx'], mappings: 'AAAA;AACA,IAAI,CAAC' } }, width: 99999, title: 'Shop' });
    assert.equal(page.html, '<p data-rk-src="src/App.jsx:2:5">a</p><p data-rk-src="/src/B.jsx">b</p><p>c</p>');
    assert.deepEqual([page.width, page.height, page.title], [4000, 900, 'Shop']);
    for (const bad of [null, {}, { html: 5 }, { error: 'x' }]) assert.throws(() => readDelivery(bad), Error);
  });
});

describe('changing a style rule', () => {
  const css = `/* .a { color: red } */\n.a,\n.b > a:before {\n  color: red;\n  padding: 4px 8px;\n}\n@media (min-width: 600px) { .a { color: blue } }\n.card { &:hover { color: green } .title { margin: 0 } }\n.x{background:url("a;b{}.png");height:3px!important}`;
  it('reads rules with comments, strings and nesting', () => {
    assert.deepEqual(cssRules(css).map(({ selector, at }) => [selector.replace(/\s+/g, ' '), at.length]), [['.a, .b > a:before', 0], ['.a', 1], ['.card', 0], ['.card:hover', 0], ['.card .title', 0], ['.x', 0]]);
    assert.equal(plainSelector('.a, .b > a:before'), plainSelector('.a,.b>a::before'));
  });
  const change = (selector, prop, value) => applyCuts(css, [editRule(css, { selector, prop, value })]);
  it('changes a value where it stands, and adds one below its shorthand', () => {
    assert.ok(change('.a, .b > a::before', 'color', '#123').includes('{\n  color: #123;\n  padding'));
    assert.ok(change('.a, .b > a::before', 'padding-left', '9px').includes('padding: 4px 8px;\n  padding-left: 9px;\n}'));
    assert.ok(change('.x', 'height', '5px').endsWith('height: 5px !important}'));
    assert.ok(change('.card .title', 'gap', '5px').includes('{ margin: 0; gap: 5px }'));
    assert.equal(editRule(css, { selector: '.none', prop: 'color', value: 'red' }), null);
  });
  it('keeps the line endings of the file', () => {
    const windows = '.a {\r\n  color: red;\r\n}';
    assert.equal(applyCuts(windows, [editRule(windows, { selector: '.a', prop: 'gap', value: '2px' })]), '.a {\r\n  color: red;\r\n  gap: 2px;\r\n}');
  });
});

describe('writing changes into the code', () => {
  const jsx = `export default function App({ size, title }) {\n  return (\n    <main>\n      <button className="h-8 px-3" type="button">Save</button>\n      <a className={\`btn \${size}\`} style={{ height: 32 }}>Go</a>\n      <h1>{title}</h1>\n      <p className={size}>Text</p>\n    </main>\n  );\n}\n`;
  const files = { 'src/App.jsx': jsx, 'src/app.css': '.btn { height: 30px }', 'index.html': '<style>.k { top: 1px }</style>\n<p class="lead">One</p>\n<b>Two</b>' };
  const at = (needle) => { const offset = jsx.indexOf(needle), lines = jsx.slice(0, offset).split('\n'); return `/src/App.jsx:${lines.length}:${lines.at(-1).length + 1}`; };
  it('swaps classes in a fixed and in a mixed class name', () => {
    assert.match(patched(files, { kind: 'class', src: at('<button'), drop: ['h-8'], add: ['h-[37px]'] })['src/App.jsx'], /className="px-3 h-\[37px\]"/);
    assert.match(patched(files, { kind: 'class', src: at('<a '), drop: [], add: ['mt-[3px]'] })['src/App.jsx'], /className=\{`btn \$\{size\} mt-\[3px\]`\}/);
    assert.match(patched(files, { kind: 'class', src: at('<h1'), drop: [], add: ['mt-[3px]'] })['src/App.jsx'], /<h1 className="mt-\[3px\]">/);
  });
  it('joins several changes of one tag', () => {
    const text = patched(files, { kind: 'class', src: at('<button'), drop: ['h-8'], add: ['h-[37px]'] }, { kind: 'class', src: at('<button'), drop: ['h-[37px]'], add: ['h-[40px]'] }, { kind: 'text', src: at('<button'), value: 'Save & close' })['src/App.jsx'];
    assert.match(text, /<button className="px-3 h-\[40px\]" type="button">\{"Save & close"\}<\/button>/);
  });
  it('writes styles onto the tag', () => {
    assert.match(patched(files, { kind: 'inline', src: at('<a '), prop: 'height', value: '30px' }, { kind: 'inline', src: at('<a '), prop: 'margin-top', value: '2px' })['src/App.jsx'], /style=\{\{ height: '30px', marginTop: '2px' \}\}/);
    assert.match(patched(files, { kind: 'inline', src: 'index.html:2:1', prop: 'height', value: '30px' })['index.html'], /<p style="height: 30px" class="lead">/);
  });
  it('puts a new colour where the old one stands', () => {
    const color = { prop: 'background-color', value: '#a30' }, rule = (css) => patched({ 'a.css': css }, { kind: 'rule', sheet: 'a.css', selector: '.k', ...color })['a.css'];
    assert.equal(rule('.k { background: #0a5; top: 0 }'), '.k { background: #a30; top: 0 }');
    assert.equal(rule('.k { background: rgb(1 2 3 / 40%) !important }'), '.k { background: #a30 !important }');
    assert.equal(rule('.k { background: url(a.png) #0a5; }'), '.k { background: url(a.png) #0a5; background-color: #a30; }');
    const onTag = (tag) => patched({ 'index.html': tag }, { kind: 'inline', src: 'index.html:1:1', ...color })['index.html'];
    assert.equal(onTag('<p style="background: red; top: 0">'), '<p style="top: 0; background: #a30">');
    assert.equal(onTag('<p style="background: url(data:image/png;base64,AA==); font-family: &quot;Inter&quot;, serif">'), '<p style="background: url(data:image/png;base64,AA==); font-family: &quot;Inter&quot;, serif; background-color: #a30">');
    const inJsx = (style) => patched({ 'a.jsx': `const a = <p style={{ ${style} }} />;` }, { kind: 'inline', src: 'a.jsx:1:11', ...color })['a.jsx'];
    assert.deepEqual([inJsx("background: 'red'"), inJsx('background: tint')], ["const a = <p style={{ background: '#a30' }} />;", "const a = <p style={{ background: tint, backgroundColor: '#a30' }} />;"]);
  });
  it('changes HTML text, and a rule in the same file', () => {
    assert.equal(patched(files, { kind: 'text', src: 'index.html:3:1', value: 'A < B' }, { kind: 'rule', sheet: 'index.html', selector: '.k', prop: 'top', value: '4px' })['index.html'], '<style>.k { top: 4px }</style>\n<p class="lead">One</p>\n<b>A &lt; B</b>');
  });
  it('finds a rule although the stylesheet has another name', () => {
    assert.equal(patched(files, { kind: 'rule', sheet: '/assets/index-9f.css', selector: '.btn', prop: 'height', value: '32px' })['src/app.css'], '.btn { height: 32px }');
  });
  it('says why something has to be done by hand', () => {
    assert.deepEqual(patched(files, { kind: 'text', src: at('<h1'), value: 'x' }, { kind: 'class', src: at('<p '), drop: [], add: ['a'] }, { kind: 'class', src: '', drop: [], add: [] }, { kind: 'rule', selector: '.zzz', prop: 'top', value: '1px' }, { kind: 'class', src: 'src/App.jsx:99:1', drop: [], add: ['a'] }).left,
      ['This part’s line in the code is not known.', 'The style rule was not found in the project.', 'This text comes from data, not from the code.', 'This class or style is made by code.', 'The code has changed since the page was copied.']);
    assert.deepEqual(patched({}, { kind: 'text', src: 'a:1:1', value: 'x' }).left, ['Open the project to save this change.']);
  });
  it('says !important again where the project does', () => {
    assert.match(patched(files, { kind: 'inline', src: 'index.html:2:1', prop: 'height', value: '30px', important: true })['index.html'], /<p style="height: 30px !important" class="lead">/);
    assert.equal(patched({ 'a.css': '.k { top: 1px !important }' }, { kind: 'rule', sheet: 'a.css', selector: '.k', prop: 'top', value: '4px' })['a.css'], '.k { top: 4px !important }');
    assert.match(patched({ 'a.css': '.k { left: 1px }' }, { kind: 'rule', sheet: 'a.css', selector: '.k', prop: 'top', value: '4px', important: true })['a.css'], /top: 4px !important/);
    assert.deepEqual(['@layer theme, utilities;', '.a { --tw-shadow: 0 }', '.a { color: red }'].map(tailwindOf), [4, 3, 0]);
    assert.deepEqual([loudClass('mt-4', 4), loudClass('mt-4', 3)], ['mt-4!', '!mt-4']);
  });
  it('names Tailwind classes', () => {
    assert.deepEqual([['height', '37px'], ['color', 'rgb(1, 2, 3)'], ['overflow', 'clip'], ['align-items', 'center'], ['flex-shrink', '0']].map(([prop, value]) => classFor(prop, value)), ['h-[37px]', 'text-[rgb(1,2,3)]', 'overflow-clip', '[align-items:center]', 'shrink-0']);
  });
});
