import assert from 'node:assert/strict';
import test from 'node:test';
import { collectFromDirectoryHandle, collectFromDrop, collectFromFileList, nothingToOpen, readDrop, readFiles } from '../src/core/fileSystem.js';
import { DEFAULT_IGNORE_PATTERNS, shouldIgnorePath } from '../src/core/ignoreRules.js';

const file = (text, { size = text.length, name = '', path = '' } = {}) => ({ name, size, webkitRelativePath: path, text: async () => text });
const unreadable = (size) => ({ size, text: () => assert.fail('a skipped file was read') });

/** A folder as a drop gives it: `{ name: 'text' | File | { …subfolder } }`. */
function entry(name, content) {
  const isFile = typeof content === 'string' || typeof content.text === 'function';
  if (isFile) return { name, isFile: true, isDirectory: false, file: (ok) => ok(typeof content === 'string' ? file(content, { name }) : content) };
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader() {
      const left = Object.entries(content).map(([key, value]) => entry(key, value));
      // Like Chrome, at most 100 at a time, then an empty list.
      return { readEntries: (ok) => setTimeout(() => ok(left.splice(0, 100))) };
    },
  };
}

/** The same folder as the writable folder picker gives it. */
function handle(name, content) {
  if (typeof content === 'string') return { kind: 'file', name, getFile: async () => file(content, { name }) };
  return { kind: 'directory', name, async *entries() { for (const [key, value] of Object.entries(content)) yield [key, handle(key, value)]; } };
}

/** A drop, which the browser empties when the event ends. */
function drop(...entries) {
  const transfer = { items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })), files: [] };
  const taken = readDrop(transfer);
  transfer.items = [];
  return taken;
}

const paths = (found) => found.candidates.map((c) => c.relPath);
const SHOP = { 'package.json': '{}', src: { 'cart.js': '1', ui: { 'Cart.jsx': '2' } }, 'README.md': '# Shop' };

test('a dropped folder is found although the browser empties the drop right away', async () => {
  const taken = drop(entry('shop', SHOP));
  assert.deepEqual([taken.name, taken.count, taken.isFolder], ['shop', 1, true]);
  const found = await collectFromDrop(taken, []);
  assert.equal(found.repoName, 'shop');
  assert.deepEqual(paths(found), ['package.json', 'src/cart.js', 'src/ui/Cart.jsx', 'README.md']);
  const files = await readFiles(found.candidates, found.loadStats);
  assert.equal(files['src/ui/Cart.jsx'].content, '2');
  assert.equal(files['src/ui/Cart.jsx'].name, 'Cart.jsx');
});

test('a dropped folder can be read a second time, with other ignore rules', async () => {
  const taken = drop(entry('shop', SHOP));
  assert.deepEqual(paths(await collectFromDrop(taken, ['src'])), ['package.json', 'README.md']);
  assert.equal(paths(await collectFromDrop(taken, [])).length, 4);
});

test('ignored folders are never looked into', async () => {
  const closed = { name: 'node_modules', isDirectory: true, createReader: () => assert.fail('an ignored folder was opened') };
  const app = entry('app', { 'a.js': '1', 'yarn.lock': 'x' });
  const { createReader } = app;
  app.createReader = () => {
    const reader = createReader();
    let first = true;
    return { readEntries: (ok) => reader.readEntries((batch) => { ok(first ? [closed, ...batch] : batch); first = false; }) };
  };
  const found = await collectFromDrop(drop(app), ['node_modules', 'yarn.lock']);
  assert.deepEqual(paths(found), ['a.js']);
  assert.deepEqual([found.loadStats.totalSeen, found.loadStats.ignoredCount], [2, 2]);
});

test('folders with more than 100 files are read completely, in order', async () => {
  const names = Array.from({ length: 250 }, (_, i) => `f${String(i).padStart(3, '0')}.js`);
  const found = await collectFromDrop(drop(entry('wide', { lib: Object.fromEntries(names.map((n) => [n, n])) })), []);
  assert.deepEqual(paths(found), names.map((n) => `lib/${n}`));
});

test('several dropped items become one project', async () => {
  const taken = drop(entry('web', { 'a.js': '1' }), entry('api', { 'b.js': '2' }), entry('notes.md', 'hi'));
  assert.deepEqual([taken.name, taken.count, taken.isFolder], ['', 3, false]);
  const found = await collectFromDrop(taken, []);
  assert.equal(found.repoName, 'dropped-files');
  assert.deepEqual(paths(found), ['web/a.js', 'api/b.js', 'notes.md']);
});

test('a drop without folders on disk falls back to its files, or says there is nothing', async () => {
  const mail = readDrop({ items: [{ kind: 'file', webkitGetAsEntry: () => null }], files: [file('hi', { name: 'mail.txt' })] });
  assert.deepEqual([mail.name, mail.isFolder], ['mail.txt', false]);
  assert.deepEqual(paths(await collectFromDrop(mail, [])), ['mail.txt']);
  assert.equal(readDrop({ items: [], files: [] }), null);
  assert.equal(readDrop({ items: [{ kind: 'string' }], files: [] }), null);
});

test('a folder that can no longer be opened fails, one inside it is only skipped', async () => {
  const gone = (name) => ({ name, isDirectory: true, createReader: () => ({ readEntries: (_, no) => no(new Error('Folder not found')) }) });
  await assert.rejects(collectFromDrop(drop(gone('shop')), []), /Folder not found/);
  const found = await collectFromDrop(drop(gone('locked'), entry('a.js', '1')), []);
  assert.deepEqual(paths(found), ['a.js']);
  assert.deepEqual(found.loadStats.unread, [['locked', -1]]);
});

test('every way to open a folder finds the same files', async () => {
  const picked = [['shop/package.json', '{}'], ['shop/src/cart.js', '1'], ['shop/src/ui/Cart.jsx', '2'], ['shop/README.md', '# Shop']].map(([path, text]) => file(text, { name: path.split('/').pop(), path }));
  const all = [await collectFromDrop(drop(entry('shop', SHOP)), ['ui']), await collectFromDirectoryHandle(handle('shop', SHOP), ['ui']), collectFromFileList(picked, ['ui'])];
  for (const found of all) {
    assert.equal(found.repoName, 'shop');
    assert.deepEqual(paths(found), ['package.json', 'src/cart.js', 'README.md']);
    assert.equal(found.loadStats.ignoredCount, 1);
  }
});

test('files are read together but stay in order, and what is skipped is noted without reading it', async () => {
  let open = 0;
  let most = 0;
  const slow = Array.from({ length: 200 }, (_, i) => ({ relPath: `f${i}.js`, open: async () => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, (i * 7) % 5));
    open--;
    return file(`${i}`);
  } }));
  const skipped = [
    { relPath: 'logo.png', open: () => unreadable(20) },
    { relPath: 'big.js', open: () => unreadable(600 * 1024) },
    { relPath: 'locked.js', open: async () => { throw new Error('locked'); } },
  ];
  const loadStats = { skippedBinary: 0, skippedTooLarge: 0, unread: [] };
  const seen = [];
  const files = await readFiles([...skipped, ...slow], loadStats, (done, total) => seen.push([done, total]));
  assert.deepEqual(Object.keys(files), slow.map((s) => s.relPath));
  assert.deepEqual(loadStats, { skippedBinary: 1, skippedTooLarge: 1, unread: [['logo.png', 20], ['big.js', 600 * 1024], ['locked.js', -1]] });
  assert.ok(most > 10 && most <= 64, `${most} files were open at once`);
  assert.deepEqual([seen.length, seen.at(-1)], [203, [203, 203]]);
});

test('reading stops when the progress callback throws, as it does after Cancel', async () => {
  let opened = 0;
  const many = Array.from({ length: 1000 }, (_, i) => ({ relPath: `f${i}.js`, open: async () => { opened++; return file('1'); } }));
  await assert.rejects(readFiles(many, { unread: [] }, (done) => { if (done > 5) throw new Error('Stopped'); }), /Stopped/);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(opened < 200, `${opened} files were still opened`);
});

test('a project with nothing to read says why', () => {
  assert.equal(nothingToOpen('new', { totalSeen: 0, ignoredCount: 0 }), 'There are no files in “new”.');
  assert.match(nothingToOpen('photos', { totalSeen: 4, ignoredCount: 0 }), /nothing it can read in “photos”/);
  assert.match(nothingToOpen('shop.zip', { totalSeen: 1, ignoredCount: 0 }), /“shop\.zip” is a compressed file\. Unpack it first/);
  assert.match(nothingToOpen('', { totalSeen: 2, ignoredCount: 0 }), /nothing it can read in what you dropped/);
});

test('virtual environments are ignored by default, whatever they are called', () => {
  for (const path of ['.venv/pyvenv.cfg', 'venv/bin/activate', 'my-env/Lib/site-packages/pip/a.py', 'app/.gradle/8.0/x.bin']) assert.ok(shouldIgnorePath(path, DEFAULT_IGNORE_PATTERNS), path);
  for (const path of ['.env', '.env.example', 'env/settings.py', 'src/venv.js']) assert.ok(!shouldIgnorePath(path, DEFAULT_IGNORE_PATTERNS), path);
});
