import assert from 'node:assert/strict';
import test from 'node:test';
import { collectFromDirectoryHandle, readFiles } from '../src/core/fileSystem.js';
import { buildConsolidatedHandoffMd } from '../src/core/handoff/export.js';
import { emptyHandoff } from '../src/core/handoff/model.js';
import {
  buildScopePlan,
  compareScope,
  fingerprint,
  readPaths,
  readScopeFile,
  saveStartingPoint,
  scopeFromImpact,
  scopeReport,
  scopeSummary,
  writeScopeFile,
} from '../src/core/handoff/scope.js';
import { analyzeImpact } from '../src/core/impact/engine.js';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';

const PROJECT = {
  'src/price.js': 'export const price = (n) => n * 2;\n',
  'src/cart.js': "import { price } from './price.js';\nexport const cart = (n) => price(n) + 1;\n",
  'src/page.js': "import { cart } from './cart.js';\nexport const page = () => cart(3);\n",
  'src/money.js': 'export const money = (n) => `$${n}`;\n',
  'src/login.js': 'export const login = () => true;\n',
  'tests/price.test.js': "import { price } from '../src/price.js';\nprice(1);\n",
  'config/db.js': 'export const url = 1;\n',
  '.env': 'API_KEY=one\n',
  'package.json': '{"name":"shop"}\n',
};
const load = (contents) => Object.fromEntries(Object.entries(contents)
  .map(([path, content]) => [path, { path, content, size: content.length, secrets: [], isSecretFile: path === '.env' }]));
const analyze = (files) => analyzeRepository({ name: 'shop', files });

function handoff({ typed = 'src/price.js', protectedText = '', sent = null, before = PROJECT, unread = [], ignore = [] } = {}) {
  const files = load(before);
  const plan = buildScopePlan({ analysis: analyze(files), paths: [...Object.keys(files), ...unread.map(([path]) => path)], typed, protectedText, sent });
  return { plan, start: saveStartingPoint({ repository: 'shop', files, unread, ignore, plan, readAt: 1000 }) };
}
function after(start, edits, { unread = [], ignore = [] } = {}) {
  const contents = { ...PROJECT, ...edits };
  for (const [path, content] of Object.entries(contents)) if (content === null) delete contents[path];
  const files = load(contents);
  const result = compareScope(start, { files, unread, ignore, analysis: analyze(files) });
  return { ...result, levels: Object.fromEntries(result.changes.map((c) => [c.path, c.level])) };
}

test('a plan adds the files that depend on the ones to change', () => {
  const { plan } = handoff();
  assert.deepEqual(plan.planned, ['src/price.js']);
  assert.deepEqual(plan.predicted.map((p) => p.path).sort(), ['src/cart.js', 'src/page.js', 'tests/price.test.js']);
  assert.match(plan.predicted.find((p) => p.path === 'src/cart.js').reason, /Imports src\/price\.js/);
});

test('every changed file is sorted by how the plan covers it', () => {
  const { start } = handoff({ protectedText: 'config' });
  const { levels, counts } = after(start, {
    'src/price.js': "import { money } from './money.js';\nexport const price = (n) => money(n * 3);\n",
    'src/cart.js': `${PROJECT['src/cart.js']}// more\n`,
    'src/money.js': 'export const money = (n) => `€${n}`;\n',
    'src/login.js': 'export const login = () => false;\n',
    'config/db.js': 'export const url = 2;\n',
  });
  assert.deepEqual(levels, {
    'config/db.js': 'protected', 'src/login.js': 'outside', 'src/money.js': 'linked', 'src/cart.js': 'predicted', 'src/price.js': 'planned',
  });
  assert.deepEqual(Object.keys(levels), ['config/db.js', 'src/login.js', 'src/money.js', 'src/cart.js', 'src/price.js'], 'worst first');
  assert.deepEqual(counts, { protected: 1, outside: 1, linked: 1, predicted: 1, planned: 1 });
});

test('an untouched project reports nothing, whatever its line endings', () => {
  const { start } = handoff();
  assert.equal(scopeSummary(after(start, {})), 'No files changed since the starting point.');
  assert.deepEqual(after(start, { 'src/price.js': PROJECT['src/price.js'].replaceAll('\n', '\r\n') }).changes, []);
});

test('protection wins over the plan', () => {
  const { plan, start } = handoff({ typed: 'src/price.js\n.env', protectedText: '.env' });
  assert.deepEqual(plan.preview.conflicts, ['.env']);
  const { changes } = after(start, { '.env': 'API_KEY=two\n' });
  assert.equal(changes[0].level, 'protected');
  assert.match(changes[0].reason, /The plan includes this file too/);
});

test('a planned folder covers only itself, while protection covers the name anywhere', () => {
  const before = { ...PROJECT, 'apps/api/src/run.js': '1\n', 'apps/api/config/a.js': '1\n' };
  const { start } = handoff({ typed: 'src/', protectedText: 'config', before });
  const { levels } = after(start, { 'src/login.js': '2\n', 'src/extra.js': 'new\n', 'apps/api/src/run.js': '2\n', 'apps/api/config/a.js': '2\n' });
  assert.deepEqual(levels, { 'apps/api/config/a.js': 'protected', 'apps/api/src/run.js': 'outside', 'src/extra.js': 'planned', 'src/login.js': 'planned' });
});

test('new, deleted and moved files are told apart', () => {
  const { start } = handoff();
  const { changes } = after(start, {
    'src/login.js': null, 'src/auth/login.js': PROJECT['src/login.js'], 'src/money.js': null, 'src/tool.js': 'export const tool = 1;\n',
  });
  assert.deepEqual(changes.map((c) => [c.path, c.change, c.from]).sort(), [
    ['src/auth/login.js', 'moved', 'src/login.js'], ['src/money.js', 'deleted', undefined], ['src/tool.js', 'added', undefined],
  ]);
});

test('moving a protected file away is still flagged', () => {
  const { start } = handoff({ protectedText: 'config/db.js' });
  const { changes } = after(start, { 'config/db.js': null, 'src/db.js': PROJECT['config/db.js'] });
  assert.deepEqual(changes.map((c) => [c.path, c.level]), [['src/db.js', 'protected']]);
});

test('a new helper and a new test count as linked, a stray new file does not', () => {
  const { start } = handoff();
  const { levels } = after(start, {
    'src/price.js': "import { round } from './round.js';\nexport const price = (n) => round(n);\n",
    'src/round.js': 'export const round = Math.round;\n', 'src/stray.js': 'export const stray = 1;\n',
  });
  assert.deepEqual(levels, { 'src/stray.js': 'outside', 'src/round.js': 'linked', 'src/price.js': 'planned' });
});

test('the handoff files themselves are not flagged, but a project file with that name elsewhere is', () => {
  const { start } = handoff();
  const { levels } = after(start, { 'HANDOFF.md': '# hi\n', 'repokit-scope.json': '{}\n', 'docs/HANDOFF.md': '# other\n' });
  assert.deepEqual(levels, { 'docs/HANDOFF.md': 'outside', 'HANDOFF.md': 'planned', 'repokit-scope.json': 'planned' });
});

test('files RepoKit cannot read are compared by size', () => {
  const unread = [['logo.png', 10], ['big.json', 900000], ['old.png', 5]];
  const { start } = handoff({ unread });
  const { changes } = after(start, {}, { unread: [['logo.png', 12], ['big.json', 900000], ['new.png', 7]] });
  assert.deepEqual(changes.map((c) => [c.path, c.change, Boolean(c.bySize)]), [['logo.png', 'edited', true], ['new.png', 'added', false], ['old.png', 'deleted', false]]);
});

test('unreadable files and a changed ignore list are counted, never reported as changes', () => {
  const { start } = handoff();
  const locked = after(start, { 'src/login.js': null }, { unread: [['src/login.js', -1]] });
  assert.deepEqual([locked.changes.length, locked.unreadable], [0, 1]);
  const ignoring = after(start, { 'config/db.js': null }, { ignore: ['config'] });
  assert.deepEqual([ignoring.changes.length, ignoring.ignored], [0, 1]);
  const before = handoff({ ignore: ['dist'] }).start;
  const showing = after(before, { 'dist/app.js': '1\n' });
  assert.deepEqual([showing.changes.length, showing.ignored], [0, 1]);
});

test('planned files that were not changed are listed', () => {
  const { start } = handoff({ typed: 'src/price.js\nsrc/new.js' });
  assert.deepEqual(after(start, { 'src/price.js': '1\n' }).untouched, ['src/new.js']);
});

test('a Change Impact result becomes a plan', () => {
  const files = load(PROJECT), impact = analyzeImpact(analyze(files), { targets: ['src/price.js'] });
  const sent = scopeFromImpact(impact);
  assert.deepEqual([sent.label, sent.planned], ['src/price.js', ['src/price.js']]);
  const { plan } = handoff({ typed: '', sent });
  assert.ok(plan.predicted.some((p) => p.path === 'src/cart.js'));
  const column = scopeFromImpact({ targets: ['Column orders.total'], findings: [
    { path: 'Column orders.total', virtual: true, relationship: 'target' }, { path: 'db/1.sql', relationship: 'definition', evidence: 'x' }, { path: 'src/api.js', relationship: 'dependent', evidence: 'Line 3: reads it.' }] });
  assert.deepEqual(column, { label: 'Column orders.total', planned: ['db/1.sql'], predicted: [{ path: 'src/api.js', reason: 'Line 3: reads it.' }] });
});

test('the saved file restores the starting point and holds no contents', () => {
  const secret = 'API_KEY=very-secret-value-123\n';
  const { start } = handoff({ protectedText: '.env', before: { ...PROJECT, '.env': secret }, unread: [['logo.png', 10]], ignore: ['dist'] });
  const text = writeScopeFile(start);
  assert.doesNotMatch(text, /very-secret|\* 2/);
  assert.ok(!text.includes(fingerprint(secret)), 'a full fingerprint would let someone test guesses of the value');
  const { start: restored } = readScopeFile(text);
  assert.deepEqual(restored, start);
  assert.deepEqual(after(restored, { '.env': secret }, { unread: [['logo.png', 10]] }).changes, []);
  assert.equal(after(restored, { '.env': 'API_KEY=other\n' }, { unread: [['logo.png', 10]] }).changes[0].level, 'protected');
});

test('damaged or unrelated files are refused', () => {
  const good = JSON.parse(writeScopeFile(handoff().start));
  const read = (patch) => readScopeFile(JSON.stringify({ ...good, ...patch })).error;
  assert.equal(read({}), undefined);
  assert.match(readScopeFile('nope').error, /not valid JSON/);
  assert.match(readScopeFile('null').error, /not a RepoKit scope file/);
  assert.match(read({ kind: 'other' }), /not a RepoKit scope file/);
  assert.match(read({ version: 2 }), /different version/);
  for (const patch of [{ files: {} }, { files: { 'a.js': 'zz' } }, { files: { 'a.js': '' } }, { unread: { 'a.png': 'x' } }, { plan: null }, { plan: { planned: [] } }, { readAt: 'soon' }]) {
    assert.match(read(patch), /damaged/, JSON.stringify(patch));
  }
});

test('typed lists accept Markdown, Windows paths and folders', () => {
  assert.deepEqual(readPaths('- `src/a.js`\n* src\\b.js\n./src/api/\n\n, src/a.js'), ['src/a.js', 'src/b.js', 'src/api']);
});

test('the preview points out names that match nothing', () => {
  const { plan } = handoff({ typed: 'src/price.js\nsrc/later.js', protectedText: 'package-lock.json\n.env' });
  assert.deepEqual([plan.preview.files, plan.preview.fresh, plan.preview.unmatched, plan.preview.guardedFiles], [1, ['src/later.js'], ['package-lock.json'], 1]);
});

test('HANDOFF.md tells the agent which files the plan covers', () => {
  const model = { ...emptyHandoff(), repository: 'shop' }, { plan } = handoff();
  const text = buildConsolidatedHandoffMd(model, { scope: plan });
  assert.match(text, /## Change Scope\n\nChange only these files/);
  assert.match(text, /- `src\/price\.js`[\s\S]*These depend on them[\s\S]*- `src\/cart\.js`/);
  assert.doesNotMatch(buildConsolidatedHandoffMd(model), /Change Scope/);
  assert.doesNotMatch(buildConsolidatedHandoffMd({ ...model, excludedSections: ['next'] }, { scope: plan }), /Change Scope/);
});

test('the summary and report say what to look at', () => {
  const { start } = handoff({ protectedText: '.env' });
  const result = after(start, { '.env': '1\n', 'src/login.js': '1\n', 'src/price.js': '1\n' });
  assert.equal(scopeSummary(result), '3 files changed, including 1 protected file and 1 file outside the plan.');
  assert.equal(scopeSummary(after(start, { 'src/price.js': '1\n' })), '1 file changed, all within the plan.');
  const report = scopeReport(start, result);
  assert.match(report, /## Protected \(1\)\n\n- `\.env`: Edited\. You protected \.env\./);
  assert.ok(report.indexOf('## Outside the plan (1)') < report.indexOf('## Planned (1)'));
});

test('opening a folder notes the files it skips, without reading them', async () => {
  const file = (size, read) => ({ kind: 'file', getFile: async () => ({ size, text: read }) });
  const fail = () => assert.fail('a skipped file was read');
  const folder = (entries) => ({ kind: 'directory', name: 'shop', entries: async function* list() { yield* Object.entries(entries); } });
  const locked = { kind: 'file', getFile: async () => { throw new Error('locked'); } };
  const { candidates, loadStats } = await collectFromDirectoryHandle(folder({
    'a.js': file(3, async () => '1'), 'logo.png': file(20, fail), 'big.js': file(600 * 1024, fail), 'locked.js': locked, dist: folder({ 'x.js': file(1, fail) }),
  }), ['dist']);
  assert.deepEqual(Object.keys(await readFiles(candidates, loadStats)), ['a.js']);
  assert.deepEqual(loadStats.unread, [['logo.png', 20], ['big.js', 600 * 1024], ['locked.js', -1]]);
});
