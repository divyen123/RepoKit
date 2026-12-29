import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { collectFromDirectoryHandle, collectFromDrop, collectFromFileList, filesInZip, nothingToOpen, openDisk, readDrop, readFiles, writeCheckedFiles, zipIn } from '../src/core/fileSystem.js';
import { DEFAULT_IGNORE_PATTERNS, IGNORE_VERSION, MAX_FILE_BYTES, shouldIgnorePath, updatedPatterns } from '../src/core/ignoreRules.js';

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
  assert.match(nothingToOpen('shop.rar', { totalSeen: 1, ignoredCount: 0 }), /“shop\.rar” is a compressed file\. Unpack it first/);
  assert.match(nothingToOpen('', { totalSeen: 2, ignoredCount: 0 }), /nothing it can read in what you dropped/);
});

test('virtual environments are ignored by default, whatever they are called', () => {
  for (const path of ['.venv/pyvenv.cfg', 'venv/bin/activate', 'my-env/Lib/site-packages/pip/a.py', 'app/.gradle/8.0/x.bin']) assert.ok(shouldIgnorePath(path, DEFAULT_IGNORE_PATTERNS), path);
  for (const path of ['.env', '.env.example', 'env/settings.py', 'src/venv.js']) assert.ok(!shouldIgnorePath(path, DEFAULT_IGNORE_PATTERNS), path);
});

test('whole copies of a project in hidden folders are not read as well', () => {
  assert.ok(shouldIgnorePath('.claude/worktrees/one/src/App.jsx', DEFAULT_IGNORE_PATTERNS));
  assert.ok(!shouldIgnorePath('.claude/settings.json', DEFAULT_IGNORE_PATTERNS));
});

test('an older ignore list gets the new names once, and keeps what was taken out by hand', () => {
  assert.ok(updatedPatterns(['dist'], 1).includes('.venv') && updatedPatterns(['dist'], 1).includes('.claude/worktrees'));
  assert.deepEqual(updatedPatterns(['dist'], 2), ['dist', '.claude/worktrees']);
  assert.deepEqual(updatedPatterns(['dist'], IGNORE_VERSION), ['dist']);
});

/** A .zip with these files in it, as a person would choose it. */
async function zipped(name, files) {
  const zip = new JSZip();
  for (const [path, text] of Object.entries(files)) zip.file(path, text);
  return Object.assign(await zip.generateAsync({ type: 'blob' }), { name });
}

test('a .zip opens like the folder in it', async () => {
  const files = await filesInZip(await zipped('shop-main.zip', { 'shop-main/package.json': '{}', 'shop-main/src/cart.js': '1', '__MACOSX/shop-main/._cart.js': 'x' }));
  const found = collectFromFileList(files, []);
  assert.deepEqual([found.repoName, paths(found)], ['shop-main', ['package.json', 'src/cart.js']]);
  assert.equal((await readFiles(found.candidates, found.loadStats))['src/cart.js'].content, '1');
  const loose = collectFromFileList(await filesInZip(await zipped('site.zip', { 'index.html': '<p>', 'css/a.css': 'a{}' })), []);
  assert.deepEqual([loose.repoName, paths(loose)], ['site', ['index.html', 'css/a.css']]);
  await assert.rejects(filesInZip(Object.assign(new Blob(['no zip']), { name: 'broken.zip' })), /“broken\.zip” could not be unpacked/);
});

test('only readable project text is unpacked for the repository scan', async () => {
  const large = 'a'.repeat(MAX_FILE_BYTES + 1);
  const picked = await filesInZip(await zipped('app.zip', {
    'app/index.html': '<h1>App</h1>', 'app/huge.html': large, 'app/logo.png': 'a', 'app/.git/index': 'b', '../outside.txt': 'no',
  }));
  assert.equal(picked.some((one) => one.name === 'outside.txt'), false);
  const opened = [];
  for (const one of picked) {
    const original = one.unpack;
    one.unpack = () => { opened.push(one.name); return original(); };
  }
  const { candidates, loadStats } = collectFromFileList(picked);
  assert.deepEqual(Object.keys(await readFiles(candidates, loadStats)), ['index.html']);
  assert.deepEqual(opened, ['index.html']);
  assert.deepEqual(loadStats.unread, [['huge.html', large.length], ['logo.png', 1]]);
  await assert.rejects(openDisk({ picked }).blob('huge.html'), /500 KB/);
});

test('saving stops before comparing or overwriting a file that is now ignored, binary or too large', async () => {
  const read = [], written = [];
  const root = {
    queryPermission: async () => 'granted',
    getFileHandle: async (name) => ({
      getFile: async () => ({ size: name === 'large.js' ? MAX_FILE_BYTES + 1 : 1, text: () => { read.push(name); return 'a'; } }),
      createWritable: async () => ({ write: async () => written.push(name), close: async () => {} }),
    }),
  };
  const change = (path) => ({ path, expected: 'a', text: 'b' });
  for (const path of ['private.js', 'logo.png', 'large.js']) {
    const result = await writeCheckedFiles(root, [change('ok.js'), change(path)], ['private.js']);
    assert.equal(result.ok, false);
    assert.match(result.error, /ignored|binary|500 KB/);
  }
  assert.deepEqual(read, ['ok.js', 'ok.js', 'ok.js']);
  assert.deepEqual(written, []);
});

test('a single dropped .zip is noticed, a folder with that name is not', () => {
  const file = { name: 'shop.zip' };
  assert.equal(zipIn({ name: 'shop.zip', count: 1, entries: [], files: [file] }), file);
  assert.equal(zipIn({ name: 'shop.zip', count: 1, entries: [{ isDirectory: true }], files: [] }), null);
  assert.equal(zipIn({ name: '', count: 2, entries: [], files: [file, file] }), null);
});

test('a page can ask for every file of the project, wherever it was opened from', async () => {
  const picked = Object.entries({ 'shop/index.html': 'page', 'shop/node_modules/a/i.js': 'a', 'shop/logo.svg': '<svg/>' }).map(([path, text]) => Object.assign(new Blob([text]), { name: path.split('/').pop(), webkitRelativePath: path }));
  const tree = { 'index.html': 'page', 'logo.svg': '<svg/>', node_modules: { a: { 'i.js': 'a' } } };
  const zip = await filesInZip(await zipped('shop.zip', { 'shop/index.html': 'page', 'shop/node_modules/a/i.js': 'a', 'shop/logo.svg': '<svg/>' }));
  for (const disk of [openDisk({ picked }), openDisk({ picked: zip }), openDisk({ handle: handle('shop', tree) }), openDisk({ drop: drop(entry('shop', tree)) })]) {
    assert.deepEqual((await disk.list('')).sort(), [['index.html', false], ['logo.svg', false], ['node_modules', true]]);
    assert.deepEqual(await disk.list('node_modules/a'), [['i.js', false]]);
    assert.equal(await (await disk.blob('node_modules/a/i.js')).text(), 'a');
    assert.deepEqual([await disk.list('gone'), await disk.list('index.html'), (await disk.blob('gone.js')) ?? null], [null, null, null]);
  }
});
