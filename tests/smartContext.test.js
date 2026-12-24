import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';
import { buildSearchIndex, expandDependencies, normalizeTask, rankFiles, searchContext, suggestCategory } from '../src/core/smartContext/retrieval.js';
import { buildSmartBundle, contextContent, planContext } from '../src/core/smartContext/contextPlan.js';
import { createAnalysisCache } from '../src/core/repository/analysisCache.js';

function fixture(contents, patterns = []) {
  const files = Object.fromEntries(Object.entries(contents).map(([path, content]) => [path, {
    path, content, size: content.length, tokenCount: Math.ceil(content.length / 4),
  }]));
  const analysis = analyzeRepository({ name: 'fixture', files, patterns });
  return { files, analysis, index: buildSearchIndex(analysis, files) };
}

test('normalizes common identifier forms and suggests categories', () => {
  assert.deepEqual(normalizeTask('parseHTTPResponse snake_case kebab-case db.cfg.ts'),
    ['parse', 'http', 'response', 'snake', 'case', 'kebab', 'case', 'database', 'config', 'typescript']);
  assert.equal(suggestCategory('Fix the slow dashboard'), 'Performance optimization');
  assert.equal(suggestCategory('Add tests for routes'), 'Testing');
});

test('ranks filename, symbol and source matches with concrete reasons', () => {
  const { index } = fixture({
    'src/dashboard.ts': 'export function renderDashboard() { return "dashboard"; }',
    'src/other.ts': 'export const label = "dashboard";',
    'src/unrelated.ts': 'export const value = 1;',
  });
  const ranked = rankFiles(index, { task: 'dashboard', category: 'Custom task' });
  assert.equal(ranked[0].path, 'src/dashboard.ts');
  assert.ok(ranked[0].reasons.some((r) => r.includes('Symbols match')));
  assert.ok(ranked[1].reasons.some((r) => r.includes('Source contains')));
  assert.deepEqual(rankFiles(index, { task: '' }), []);
  assert.deepEqual(rankFiles(index, { task: 'unmatchedword' }), []);
  assert.deepEqual(rankFiles(index, { task: 'dashboard' }), rankFiles(index, { task: 'dashboard' }));
});

test('expands dependency cycles once and respects test and config options', () => {
  const { index } = fixture({
    'src/board.ts': "import './helper'; export const board = 1;",
    'src/helper.ts': "import './board'; export const helper = 1;",
    'src/board.test.ts': "import './board';",
    'package.json': '{"name":"fixture"}',
  });
  const ranked = rankFiles(index, { task: 'board' }).filter((r) => r.path === 'src/board.ts');
  const expanded = expandDependencies(index, ranked, { depth: 3, includeTests: true, includeConfig: true });
  assert.equal(new Set(expanded.map((r) => r.path)).size, expanded.length);
  assert.ok(expanded.some((r) => r.path === 'src/helper.ts' && r.kind === 'dependency'));
  assert.ok(expanded.some((r) => r.path === 'src/board.test.ts'));
  const filtered = expandDependencies(index, ranked, { depth: 3, includeTests: false, includeConfig: false });
  assert.ok(!filtered.some((r) => r.path.endsWith('.test.ts') || r.path === 'package.json'));
  assert.equal(expandDependencies(index, ranked, { depth: 0 }).length, 1);
});

test('only indexes files present in the eligible repository analysis', () => {
  const { index } = fixture({ 'src/a.ts': 'export const a = 1;', 'vendor/b.ts': 'export const hidden = 1;' }, ['vendor']);
  assert.deepEqual(index.docs.map((d) => d.path), ['src/a.ts']);
  assert.deepEqual(searchContext(index, { task: 'hidden' }), []);
});

test('plans within budget, deduplicates and reports mandatory conflicts', () => {
  const { files, analysis } = fixture({ 'a.ts': 'a'.repeat(600), 'b.ts': 'b'.repeat(600) });
  const recommendations = [
    { path: 'a.ts', kind: 'direct' }, { path: 'a.ts', kind: 'direct' }, { path: 'b.ts', kind: 'dependency' },
  ];
  const plan = planContext({ files, analysis, recommendations, task: 'work', budget: 100, reserve: 10,
    overrides: { 'a.ts': 'pin', 'b.ts': 'pin' } });
  assert.equal(plan.selected.length, 2);
  assert.equal(plan.overBudget, true);
  const automatic = planContext({ files, analysis, recommendations, task: 'work', budget: 100, reserve: 10 });
  assert.equal(automatic.overBudget, false);
  assert.ok(automatic.bundle.totalTokens <= 90);
  const excluded = planContext({ files, analysis, recommendations, task: 'work', budget: 1000,
    overrides: { 'a.ts': 'exclude' } });
  assert.ok(!excluded.selected.includes('a.ts'));
});

test('formats labeled excerpts, structural summaries and task wrappers', () => {
  const { files, analysis } = fixture({ 'src/a.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\nexport function dashboard() {}\nnine\nten\neleven' });
  const meta = analysis.files[0];
  const excerpt = contextContent(files['src/a.ts'], meta, 'dashboard', 'sections');
  assert.match(excerpt, /lines omitted/);
  assert.match(excerpt, /8: export function dashboard/);
  assert.match(contextContent(files['src/a.ts'], meta, '', 'summary'), /Structural summary/);
  const bundle = buildSmartBundle({ files, analysis, paths: ['src/a.ts'], task: 'A < B', format: 'xml' });
  assert.match(bundle.text, /<task>\nA &lt; B\n<\/task>/);
  assert.match(bundle.text, /<file path="src\/a.ts">/);
});

test('masks a private key even when an excerpt holds only the end of it', () => {
  const body = 'A1b2C3d4'.repeat(8);
  const { files, analysis } = fixture({ 'src/a.ts': [
    'export const key = `-----BEGIN PRIVATE ' + 'KEY-----', body, body, body, body, '-----END PRIVATE ' + 'KEY-----`;',
    'export function dashboard() {}',
  ].join('\n') });
  const { text } = buildSmartBundle({ files, analysis, paths: ['src/a.ts'], task: 'dashboard', mode: 'sections',
    format: 'markdown', packer: { maskSecretsInOutput: true } });
  assert.match(text, /Excerpt from src\/a.ts/);
  assert.doesNotMatch(text, /BEGIN/);
  assert.match(text, /\[REDACTED_SECRET\]`;\n7: export function dashboard/);
  assert.doesNotMatch(text, /A1b2C3d4/);
});

test('cache and rebuilt indexes follow repository identity and content changes', () => {
  const first = fixture({ 'a.ts': 'export const oldWidget = 1;' });
  const next = fixture({ 'a.ts': 'export const newPanel = 1;' });
  const cache = createAnalysisCache();
  cache.set(first.files, 'repo', '[]', first.index);
  assert.equal(cache.get(next.files, 'repo', '[]'), null);
  assert.equal(rankFiles(next.index, { task: 'newPanel' })[0].path, 'a.ts');
  assert.deepEqual(rankFiles(next.index, { task: 'oldWidget' }), []);
});

test('worker indexes, searches and calculates an equivalent baseline', async () => {
  const { files, analysis } = fixture({ 'src/board.ts': 'export function board() { return 1; }' });
  const url = new URL('../src/core/smartContext/search.worker.js', import.meta.url).href;
  const worker = new Worker(`
    const { parentPort } = require('node:worker_threads');
    globalThis.self = { postMessage: (message) => parentPort.postMessage(message) };
    import(${JSON.stringify(url)}).then(() => parentPort.on('message', (data) => self.onmessage({ data })));
  `, { eval: true });
  try {
    let response = once(worker, 'message');
    worker.postMessage({ type: 'init', analysis, files });
    assert.equal((await response)[0].type, 'ready');
    response = once(worker, 'message');
    worker.postMessage({ type: 'search', id: 1, options: { task: 'board' } });
    const [result] = await response;
    assert.equal(result.results[0].path, 'src/board.ts');
    response = once(worker, 'message');
    worker.postMessage({ type: 'baseline', id: 2, options: { task: 'board', format: 'xml' } });
    const [baseline] = await response;
    const expected = buildSmartBundle({ files, analysis, paths: ['src/board.ts'], task: 'board', format: 'xml' });
    assert.equal(baseline.tokens, expected.totalTokens);
  } finally {
    await worker.terminate();
  }
});
