import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { giveAddress } from '../src/core/run/address.js';
import { exportsOf, importsOf, readBarrel } from '../src/core/run/barrel.js';
import { createSite, siteRoot } from '../src/core/run/build.js';
import { convert, markJsx } from '../src/core/run/convert.js';
import { classWords, isTailwindCss, joinCss, scopeCss, splitImports } from '../src/core/run/css.js';
import { createDisk, diskOfFiles, typed } from '../src/core/run/disk.js';
import { DEFAULT_IGNORE_PATTERNS, MAX_FILE_BYTES } from '../src/core/ignoreRules.js';
import { lockedVersions, withPackages } from '../src/core/run/packages.js';
import { createResolver, fromExports, looseJson, readAliases } from '../src/core/run/resolve.js';

const diskWith = (files) => createDisk(diskOfFiles(files), { runApp: true, builtRoot: 'dist' }), json = JSON.stringify;
/** A long word, such as a picture written into the code. Reading it must not take longer than reading the rest. */
const LONG = 'a'.repeat(400_000), quickly = (work) => { const start = performance.now(), result = work(); assert.ok(performance.now() - start < 1500, 'it took too long'); return result; };

/** Runs prepared modules the way the page does, without a page. */
function run({ modules }, given = {}) {
  const all = new Map(modules.map((one) => [one.id, one])), done = new Map();
  const load = (id) => {
    const one = all.get(id);
    if (!one || one.isEmpty) return {};
    if (done.has(id)) return done.get(id).exports;
    const module = { exports: {} }; done.set(id, module);
    if (one.links) { for (const [name, [from, there]] of Object.entries(one.links)) Object.defineProperty(module.exports, name, { enumerable: true, get: () => (there === '*' ? load(from) : load(from)[there]) }); for (const from of one.all) for (const name of Object.keys(load(from))) if (!(name in module.exports)) module.exports[name] = load(from)[name]; return module.exports; }
    const require = (name) => { if (!one.deps[name] || one.deps[name] === 'rk:none') throw new Error(`Cannot find module '${name}'`); return load(one.deps[name]); };
    if (one.code !== undefined) new Function('require', 'module', 'exports', '__rk_meta', '__rk_import', '__rk', 'given', one.code)(require, module, module.exports, { env: {} }, async (name) => name, { asset: (name) => name }, given);
    return module.exports;
  };
  return load;
}

const REACT = { 'node_modules/react/package.json': '{"name":"react","version":"19.0.0","main":"index.js"}', 'node_modules/react/index.js': 'exports.createElement = (type, props) => ({ type, props });', 'node_modules/react/jsx-runtime.js': 'exports.jsx = exports.jsxs = (type, props) => ({ type, props }); exports.Fragment = "all";' };
const ICONS = { 'node_modules/icons/package.json': '{"name":"icons","module":"index.js","sideEffects":false}', 'node_modules/icons/index.js': "export { default as Star } from './star.js';\nexport { default as Moon } from './moon.js';\nexport * from './more.js';", 'node_modules/icons/star.js': 'export default "star";', 'node_modules/icons/moon.js': 'export default "moon";', 'node_modules/icons/more.js': 'export const Sun = "sun";' };
const APP = {
  ...REACT, ...ICONS,
  'package.json': json({ dependencies: { react: '^19.0.0', icons: '1.0.0', 'not-here': '^2.1.0' } }),
  'index.html': '<!doctype html><html><head><title>Boats</title><script async src="https://www.googletagmanager.com/gtag/js?id=1"></script></head><body><div id="root"></div><img src="/boat.png"><img src="gone.png"><script type="module" src="/src/main.jsx"></script></body></html>',
  'public/boat.png': 'x',
  'src/main.jsx': "import { Star } from 'icons';\nimport App from '@/App';\nimport './main.css';\ngiven.shown = [App(), Star];\nexport const later = () => import('./Later');",
  'src/App.tsx': "import names from './App.module.css';\nimport sail from './sail.png';\ntype Props = { big?: boolean };\nexport default function App({ big }: Props = {}) {\n  return (\n    <main className={names.big}>\n      <img src={sail} alt={big ? 'Big' : 'Small'} />\n    </main>\n  );\n}",
  'src/App.module.css': '.big { color: red }', 'src/main.css': '@import "./base.css"; body { background: url(./sail.png) }', 'src/base.css': 'body { margin: 0 }', 'src/sail.png': 'x',
  'src/Later.jsx': "import thing from 'not-here';\nexport default () => <p className=\"mt-4\">{thing}</p>;",
};
const siteOf = (files, path = 'index.html', more = {}) => createSite({ disk: diskWith(files), path, runApp: true, ...more });
const ids = ({ modules }) => modules.map(({ id }) => id).sort();

describe('running a page of a project', () => {
  it('previews only HTML, styles and local assets before a user starts the app', async () => {
    const opened = [], files = diskOfFiles({
      'index.html': '<title>Home</title><link rel="stylesheet" href="site.css"><h1 onclick="go()">Hello</h1><img src="local.png"><img src="https://example.invalid/p.png"><script src="main.js"></script><script type="module">import "missing"</script>',
      'site.css': '@import "https://example.invalid/x.css"; h1{color:teal}',
      'local.png': new Blob(['picture']), 'main.js': 'go()', '.env': 'VITE_NAME=private',
      'node_modules/missing/index.js': 'go()',
    });
    const disk = createDisk({ ...files, blob: (path) => { opened.push(path); return files.blob(path); } });
    const site = await createSite({ disk, path: 'index.html', runApp: false });
    const preview = await site.open('index.html');
    assert.equal(preview.needsRun, true);
    assert.deepEqual(opened.sort(), ['index.html', 'site.css']);
    assert.equal(preview.modules, undefined);
    assert.match(preview.html, /h1\{color:teal\}/);
    assert.match(preview.html, /rk-asset:local\.png/);
    assert.doesNotMatch(preview.html, /script|onclick|example\.invalid/);
  });

  it('applies ignore rules and the text limit to on-demand reads, including installed packages', async () => {
    const attempted = [], big = { size: MAX_FILE_BYTES + 1, text: () => { attempted.push('big'); } };
    const files = diskOfFiles({
      'index.html': 'ok', '.env': 'SECRET=private', 'large.js': big, 'node_modules/lib/large.js': big,
      'node_modules/lib/dist/main.js': 'module.exports = 1', 'node_modules/lib/private.js': 'private', 'logo.png': new Blob(['img']),
    });
    const source = { ...files, blob: (path) => { attempted.push(path); return files.blob(path); } };
    const preview = createDisk(source), app = createDisk(source, { patterns: [...DEFAULT_IGNORE_PATTERNS, 'private.js'], runApp: true });
    assert.equal(await preview.isFolder('node_modules'), false);
    for (const path of ['.env', 'logo.png', '../index.html', 'node_modules/lib/private.js', '.git/config', 'dist/other.js']) {
      await assert.rejects(app.text(path), /ignored or binary/);
    }
    assert.equal(await app.blob('.env'), null);
    assert.deepEqual(attempted, []);
    for (const path of ['large.js', 'node_modules/lib/large.js']) await assert.rejects(app.text(path), /500 KB/);
    assert.deepEqual(attempted, ['large.js', 'node_modules/lib/large.js']);
    assert.equal(await app.text('node_modules/lib/dist/main.js'), 'module.exports = 1');
    assert.equal(await app.text('index.html'), 'ok');
  });

  it('prepares a React page with everything it needs, and nothing else', async () => {
    const site = await siteOf(APP), page = await site.open('index.html'), given = {};
    assert.deepEqual([page.title, page.root, page.address, page.needsRun, page.entries], ['Boats', '', '/', true, ['src/main.jsx']]);
    assert.deepEqual([page.missing, page.packages, page.problems, page.unsupported], [['gone.png'], [], [], []]);
    for (const id of ['src/App.tsx', 'src/App.module.css', 'src/main.css', 'node_modules/icons/star.js']) assert.ok(ids(page).includes(id), id);
    for (const id of ['node_modules/icons/moon.js', 'node_modules/icons/more.js', 'src/Later.jsx']) assert.ok(!ids(page).includes(id), `${id} is not needed yet`);
    assert.doesNotMatch(page.html, /googletagmanager/, 'looking at your own page is not a visit');
    assert.match(page.html, /src="rk-asset:public\/boat\.png"/);
    assert.match(page.html, /<script>__rk\.start\(\)<\/script><\/body>/);
    run(page, given)('src/main.jsx');
    const [main, star] = given.shown;
    assert.equal(star, 'star');
    assert.deepEqual([main.type, main.props['data-rk-src'], main.props.children.props['data-rk-src'], main.props.children.props.alt], ['main', 'src/App.tsx:6:5', 'src/App.tsx:7:7', 'Small']);
    assert.match(main.props.className, /^big_\w+$/);
    assert.equal(main.props.children.props.src, 'rk-asset:src/sail.png');
  });
  it('gives a page more when it asks for it, and says which package is not there', async () => {
    const site = await siteOf(APP);
    const page = await site.open('index.html', 1), more = await site.more('./Later', 'src/main.jsx', 1);
    assert.deepEqual([more.id, ids(more), more.words.includes('mt-4')], ['src/Later.jsx', ['rk:empty', 'src/Later.jsx'], true]);
    assert.ok(!ids(more).some((id) => ids(page).includes(id)), 'nothing is sent twice');
    assert.deepEqual((await (await siteOf({ ...APP, 'src/main.jsx': "import './Later';" })).open('index.html')).packages, [{ name: 'not-here', version: '^2.1.0' }]);
  });
  it('opens a second page of the same project', async () => {
    const files = { ...APP, 'about/index.html': '<title>About</title><link rel="stylesheet" href="../src/base.css"><h1>Hi</h1>', 'plain.html': '<p>No script</p>' }, site = await siteOf(files);
    await site.open('index.html');
    const about = await site.open('about/index.html', 2), plain = await site.open('plain.html', 3);
    assert.deepEqual([about.title, about.address, about.needsRun, about.modules, about.entries], ['About', '/about', false, [], []]);
    assert.match(about.html, /<style data-rk-sheet="src\/base\.css"[^>]*>body \{ margin: 0 \}<\/style><h1 data-rk-src="about\/index\.html:1:\d+">/);
    assert.equal(plain.title, 'plain.html');
  });
  it('goes on when one file can’t be read, and names the line', async () => {
    const page = await (await siteOf({ ...APP, 'src/App.tsx': 'export default function App() {\n  return <main>;\n}' })).open('index.html');
    assert.equal(page.problems.length, 1);
    assert.match(page.problems[0], /^src\/App\.tsx:\d+ could not be read: /);
    assert.ok(ids(page).includes('src/main.jsx'));
  });
  it('asks for no package that a library only tries', async () => {
    const files = { ...REACT, 'package.json': json({ dependencies: { react: '19', moves: '1' } }), 'index.html': '<script type="module">import moves from "moves"; given.is = moves;</script>', 'node_modules/moves/package.json': '{"main":"i.js"}', 'node_modules/moves/i.js': 'let test = "own"; try { test = require("@emotion/test").default; } catch {} module.exports = test;' };
    const page = await (await siteOf(files)).open('index.html'), given = {};
    assert.deepEqual([page.packages, page.missing], [[], []]);
    run(page, given)(page.entries[0]);
    assert.equal(given.is, 'own', 'a stand-in would have looked like the real thing');
  });
  it('takes a finished site as it is', async () => {
    const files = { 'package.json': '{}', 'dist/index.html': '<script type="module" src="/assets/app.js"></script><link rel="stylesheet" href="/assets/app.css">', 'dist/assets/app.js': "import('left-pad').catch(() => {}); given.ok = true;", 'dist/assets/app.css': 'b{color:red}' };
    assert.equal(await siteRoot(diskWith(files), 'dist/index.html'), 'dist');
    const page = await (await siteOf(files, 'dist/index.html')).open('dist/index.html');
    assert.deepEqual([page.missing, page.packages, page.entries], [[], [], ['dist/assets/app.js']]);
  });
  it('knows the top of a plain site and of an app inside another folder', async () => {
    assert.equal(await siteRoot(diskWith({ 'site/index.html': '', 'site/a/b.html': '' }), 'site/a/b.html'), 'site');
    assert.equal(await siteRoot(diskWith({ 'package.json': '{}', 'web/package.json': '{}', 'web/index.html': '' }), 'web/index.html'), 'web');
  });
  it('shares pictures and public files, but no settings', async () => {
    const page = await (await siteOf({ ...APP, '.env': 'VITE_NAME="Harbor"\nSECRET=1', 'data.json': '{}' })).open('index.html');
    assert.ok(page.assets.includes('public/boat.png') && page.assets.includes('src/sail.png'));
    assert.ok(!page.assets.some((path) => /\.env|package\.json|data\.json/.test(path)));
    assert.deepEqual([page.env.VITE_NAME, 'SECRET' in page.env], ['Harbor', false]);
  });
  it('leaves files alone that it can’t turn into code yet', async () => {
    const page = await (await siteOf({ ...APP, 'src/App.tsx': "import './look.scss';\nimport Card from './Card.vue';\nexport default () => <main>{Card}</main>;", 'src/look.scss': '', 'src/Card.vue': '' })).open('index.html');
    assert.deepEqual(page.unsupported.sort(), ['src/Card.vue', 'src/look.scss']);
  });
});

describe('finding files', () => {
  it('follows the names of a project and of its packages', async () => {
    const files = { 'web/tsconfig.json': '{\n  // where things are\n  "compilerOptions": { "baseUrl": ".", "paths": { "~ui/*": ["src/ui/*"], } }\n}', 'web/vite.config.js': "import path from 'path';\nexport default { resolve: { alias: { '#lib': path.resolve(__dirname, './src/lib') } } };", 'web/src/ui/Card.tsx': '', 'web/src/lib/time.ts': '', 'web/src/pages/index.jsx': '', 'web/public/logo.svg': '', 'node_modules/@org/kit/package.json': json({ exports: { '.': { import: './esm.js', require: './cjs.js' }, './parts/*': './parts/*.js', './secret/*': null } }), 'node_modules/@org/kit/esm.js': '', 'node_modules/@org/kit/cjs.js': '', 'node_modules/@org/kit/parts/menu.js': '', 'node_modules/old/package.json': json({ main: 'node.js', browser: { './node.js': './web.js', fs: false } }), 'node_modules/old/node.js': '', 'node_modules/old/web.js': '' };
    const disk = diskWith(files), aliases = await readAliases(disk, 'web'), find = createResolver({ disk, root: 'web', aliases }), from = 'web/src/pages/index.jsx';
    assert.deepEqual(Object.fromEntries(aliases), { '~ui': 'web/src/ui', '#lib': 'web/src/lib', '@': 'web/src' });
    const all = await Promise.all(['~ui/Card', '#lib/time.js', '@/ui/Card', '../pages', '/logo.svg', '@org/kit', '@org/kit/parts/menu', '@org/kit/secret/x', 'nothing'].map((name) => find(name, from)));
    assert.deepEqual(all, ['web/src/ui/Card.tsx', 'web/src/lib/time.ts', 'web/src/ui/Card.tsx', 'web/src/pages/index.jsx', 'web/public/logo.svg', 'node_modules/@org/kit/esm.js', 'node_modules/@org/kit/parts/menu.js', null, null]);
    assert.equal(await find('@org/kit', from, true), 'node_modules/@org/kit/cjs.js');
    assert.deepEqual([await find('./node.js', 'node_modules/old/index.js'), await find('fs', 'node_modules/old/node.js')], ['node_modules/old/web.js', false]);
  });
  it('reads the exports of a package', () => {
    const exports = { '.': [{ worker: './w.js' }, { browser: { import: './b.js' }, default: './d.js' }], './*': './all/*.js', './icons/*': './icons/*/index.js' };
    assert.deepEqual(['.', './a', './icons/star'].map((part) => fromExports(exports, part, ['browser', 'import'])), ['./b.js', './all/a.js', './icons/star/index.js']);
    assert.deepEqual([fromExports('./x.js', '.', []), fromExports('./x.js', './a', [])], ['./x.js', null]);
  });
  it('reads settings with comments', () => assert.deepEqual([looseJson('{ "a": "//x", /* b */ "c": [1, 2,], }'), looseJson('{ no')], [{ a: '//x', c: [1, 2] }, null]));
  it('looks through folders without packages and finished files', async () => {
    const disk = diskWith({ 'a.js': '', 'src/b.js': '', 'node_modules/x/c.js': '', 'dist/d.js': '' });
    assert.deepEqual(await disk.under(''), ['a.js', 'src/b.js']);
    assert.deepEqual([await disk.isFile('src'), await disk.isFolder('src'), await disk.isFile('src/b.js'), await disk.text('src/b.js')], [false, true, true, '']);
  });
  it('says what a picture is, because the browser would not draw it otherwise', () => assert.deepEqual([typed('a.svg', new Blob(['<svg/>'])).type, typed('a.png', new Blob(['x'])).type, typed('a.svg', new Blob([], { type: 'x/y' })).type], ['image/svg+xml', '', 'x/y']));
});

describe('turning code into what a browser runs', () => {
  it('writes the place on every part that ends up on the page', () => {
    const code = "import { Link } from 'router';\nimport { Mesh } from 'three';\nimport Own from './Own';\nexport default () => (\n  <>\n    <Link to=\"/\"><b>1</b></Link>\n    <Own /><mesh /><Mesh />\n  </>\n);", marked = markJsx(code, 'src/a "b".jsx');
    assert.deepEqual(marked.match(/<[\w.]+(?: data-rk-src="[^"]*")?/g), ['<Link data-rk-src="src/a &quot;b&quot;.jsx:6:5"', '<b data-rk-src="src/a &quot;b&quot;.jsx:6:18"', '<Own', '<mesh', '<Mesh']);
    assert.equal(markJsx('const a = b <c && d;', 'x.js'), 'const a = b <c && d;');
  });
  it('keeps a file’s own names when it passes on those of another', () => {
    const { code, needs, isModule } = convert("export * from './other';\nexport const size = 1;", 'a.js'), exports = {};
    new Function('require', 'exports', code)(() => ({ size: 2, color: 'red' }), exports);
    assert.deepEqual([exports.size, exports.color, needs, isModule], [1, 'red', ['./other'], true]);
  });
  it('lets two files need each other', () => {
    const files = { a: convert("import { two } from 'b';\nexport function one() { return 1; }\nexport const sum = one() + two();", 'a.js').code, b: convert("import { one } from 'a';\nexport function two() { return one() + 1; }", 'b.js').code }, done = {};
    const load = (name) => { if (!done[name]) { done[name] = {}; new Function('require', 'exports', files[name])(load, done[name]); } return done[name]; };
    assert.equal(load('a').sum, 3);
  });
  it('knows what a file can do without', () => {
    const { needs, tried } = convert("try { require('extra'); } catch {}\nconst x = require('real');\nif (dev) require('./cjs/x.development.js');", 'a.js');
    assert.deepEqual([needs, [...tried]], [['extra', 'real'], ['extra']]);
  });
  it('gives the page an address of its own', () => {
    assert.equal(giveAddress('window.location.href; location.reload(); const { location: at } = data; a.location = 1; history.back();'), '__rk_location.href; __rk_location.reload(); const { location: at } = data; a.location = 1; __rk_history.back();');
    assert.equal(giveAddress('function go(location) { return location.x; }'), 'function go(location) { return location.x; }');
    assert.equal(giveAddress('this is { not code location'), 'this is { not code location');
  });
  it('reads long words as fast as short ones', () => {
    const code = `const art = "data:image/png;base64,${LONG}";\nexport default art;`;
    quickly(() => convert(code, 'a.jsx', { isOwn: true }));
    quickly(() => importsOf(code)); quickly(() => exportsOf(code)); quickly(() => readBarrel(code)); quickly(() => classWords(code)); quickly(() => giveAddress(`location; ${code}`));
    quickly(() => scopeCss(`.a { background: url(data:image/png;base64,${LONG}) } .b { color: red }`, 'a.css')); quickly(() => splitImports(`@import url(${LONG}); a{}`));
  });
});

describe('files that only pass on others', () => {
  it('are read like a list', () => {
    const { names, stars } = readBarrel("'use client';\n// icons\nimport Star from './star.js';\nexport { default as Moon, type Size } from './moon.js';\nexport * from './more.js';\nexport * as all from './all.js';\nexport { Star };");
    assert.deepEqual([[...names], stars], [[['Moon', ['./moon.js', 'default']], ['all', ['./all.js', '*']], ['Star', ['./star.js', 'default']]], ['./more.js']]);
    assert.equal(readBarrel("export * from './a.js';\nsetUp();"), null);
  });
  it('tell which names somebody takes', () => {
    const wants = importsOf("import React, { useState as use } from 'react';\nimport * as three from 'three';\nimport type { A } from 'types';\nexport { b } from './b';\nconst c = require('c');");
    assert.deepEqual([[...wants.get('react')], wants.get('three'), wants.has('types'), [...wants.get('./b')], wants.get('c')], [['default', 'useState'], 'all', false, ['b'], 'all']);
    const offers = exportsOf("export const a = 1;\nexport default function b() {}\nexport { c as d };\nexport * from './e';");
    assert.deepEqual([[...offers.names].sort(), offers.stars, offers.isOpen], [['a', 'd', 'default'], ['./e'], false]);
  });
});

describe('stylesheets of a project', () => {
  it('are joined with what they import', async () => {
    const { imports, rest } = splitImports('/* @import "no.css"; */ @import url("https://fonts.test/css?family=A:wght@1;2") layer(base) print; @import "b.css"; a{content:"@import"}');
    assert.deepEqual(imports, [{ href: 'https://fonts.test/css?family=A:wght@1;2', how: 'layer(base) print' }, { href: 'b.css', how: '' }]);
    assert.match(rest, /a\{content:"@import"\}$/);
    const files = { 'b.css': '@import "a.css"; b{background:url(b.png)}' }, lost = [];
    const css = await joinCss({ css: '@import "b.css" screen; @import "c.css"; @import "tailwindcss"; a{background:url("#x") }', from: 'a.css', find: (href) => (href in files || href === 'a.css' ? href : null), read: (path) => files[path], load: () => null, asset: (href) => `new-${href}`, keep: (href) => href === 'tailwindcss', onMissing: (href) => lost.push(href) });
    assert.equal(css.replace(/\s+/g, ' '), '@import "tailwindcss" ; @media screen{ b{background:url("new-b.png")}} a{background:url("#x") }');
    assert.deepEqual(lost, ['c.css']);
  });
  it('get class names of their own when they are modules', () => {
    const { css, names } = scopeCss('.card:hover, .card > :global(.open) { background: url(a.b.png) }\n@media (min-width: 2.5rem) { .card .title { margin: .5rem } }', 'src/Card.module.css'), { card, title } = names;
    assert.deepEqual(Object.keys(names), ['card', 'title']);
    assert.equal(css.replace(/\s+/g, ' '), `.${card}:hover, .${card} > .open { background: url(a.b.png) } @media (min-width: 2.5rem) { .${card} .${title} { margin: .5rem } }`);
  });
  it('can take a look from another class, also from another file', async () => {
    const { css, names } = scopeCss('.base { gap: 1px }\n.card { /* a */ composes: base open from global; color: red }\n.big { composes: base; composes: card }', 'a.module.css'), [base] = names.base.split(' ');
    assert.deepEqual(names, { base, card: `${base.replace('base', 'card')} base open`, big: `${base.replace('base', 'big')} ${base} ${base.replace('base', 'card')} base open` });
    assert.doesNotMatch(css, /composes/);
    const files = { 'index.html': '<script type="module">import look from "./a.module.css"; given.look = look;</script>', 'a.module.css': '.first { composes: soft from "./b.module.css"; color: red }\n.second { composes: first }', 'b.module.css': '.soft { color: blue }' };
    const page = await (await siteOf(files)).open('index.html'), given = {};
    run(page, given)(page.entries[0]);
    assert.match(given.look.first, /^first_\w+ soft_\w+$/);
    assert.match(given.look.second, /^second_\w+ first_\w+ soft_\w+$/);
  });
  it('ask Tailwind for every word it may know', () => {
    const words = classWords('<p className={`mt-4 ${big ? "text-[2rem]" : "sm:hidden"}`}>');
    for (const word of ['mt-4', 'text-[2rem]', 'sm:hidden']) assert.ok(words.has(word), word);
    assert.deepEqual(['@import "tailwindcss";', '@tailwind base;', '@import "tailwind-x.css";'].map(isTailwindCss), [true, true, false]);
  });
});

describe('packages that are not there', () => {
  const server = (packages) => { const asked = []; return { asked, get: async (url) => {
    asked.push(url);
    const { pathname, search, host } = new URL(url), [, name, version] = pathname.replace('/v1/packages', '').match(/^\/npm\/((?:@[^/]+\/)?[^/@]+)(?:@([^/]+))?/), found = packages[name], reply = (body) => ({ ok: true, json: async () => body, blob: async () => new Blob([body]) });
    if (!found) return { ok: false, status: 404 };
    if (pathname.endsWith('/resolved')) return reply({ version: search.includes('%5E') ? found.version : 'latest-1' });
    if (host === 'data.jsdelivr.com') return reply({ files: Object.keys(found.files).map((path) => ({ name: `/${path}` })) });
    const path = pathname.split(`@${version}/`)[1];
    return path === 'package.json' ? { ok: true, json: async () => JSON.parse(found.files[path]), blob: async () => new Blob([found.files[path]]) } : reply(found.files[path]);
  } }; };
  it('are read as if they were in node_modules, with what they need', async () => {
    const { get, asked } = server({ kit: { version: '2.1.0', files: { 'package.json': json({ main: 'lib/i.js', dependencies: { inner: '^1.0.0' } }), 'lib/i.js': 'module.exports = require("inner");' } }, inner: { version: '1.0.3', files: { 'package.json': '{"main":"i.js"}', 'i.js': 'module.exports = 7;' } } });
    const disk = withPackages(diskWith({ 'package.json': json({ dependencies: { kit: '^2.0.0' } }), 'index.html': '<script type="module">import kit from "kit"; given.kit = kit;</script>', 'node_modules/own/i.js': '1' }), '', { get });
    assert.equal(await disk.isFolder('node_modules/kit'), false);
    assert.equal(asked.length, 0, 'nobody is asked before somebody says yes');
    disk.add([{ name: 'kit', version: '^2.0.0' }, { name: 'own', version: '1' }]);
    const page = await (await createSite({ disk, path: 'index.html', runApp: true })).open('index.html'), given = {};
    run(page, given)(page.entries[0]);
    assert.deepEqual([given.kit, page.packages], [7, []]);
    assert.equal(await disk.text('node_modules/own/i.js'), '1', 'what is there comes from the folder');
    assert.ok(!asked.some((url) => url.includes('own')));
  });
  it('that nobody knows stay missing', async () => {
    const disk = withPackages(diskWith({}), '', { get: server({}).get });
    disk.add([{ name: 'gone', version: '^1.0.0' }]);
    assert.deepEqual([await disk.isFolder('node_modules/gone'), await disk.isFile('node_modules/gone/package.json')], [false, false]);
  });
  it('come in the versions that were installed before', () => assert.deepEqual(lockedVersions({ packages: { '': { version: '1' }, 'node_modules/@a/b': { version: '3.1.0' }, 'node_modules/c': { version: '2.0.0' }, 'node_modules/c/node_modules/d': { version: '9.0.0' } } }), { '@a/b': '3.1.0', c: '2.0.0' }));
});
