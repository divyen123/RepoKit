import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';
import { analyzeImpact, classifyImpact, getImpactIndex, reconstructPath, supportingFiles } from '../src/core/impact/engine.js';
import { buildImpactGraph } from '../src/core/impact/graph.js';
import { buildVerification, checklistText, contextSelection, impactReport } from '../src/core/impact/report.js';
import { sameImpactSource } from '../src/core/impact/lifecycle.js';
import { buildSearchIndex, searchContext } from '../src/core/smartContext/retrieval.js';

function fixture(contents) {
  const files = Object.fromEntries(Object.entries(contents).map(([path, content]) => [path, { path, content }]));
  return { files, analysis: analyzeRepository({ name: 'example', files }) };
}
const sample = () => fixture({
  'src/base.js': 'export function first() {} export function second() {}',
  'src/direct.js': "import { first } from './base'; export function direct() { first(); }",
  'src/other.js': "import { second } from './base'; export function other() { second(); }",
  'src/outer.js': "import { direct } from './direct'; export const outer = direct;",
  'src/direct.test.js': "import { direct } from './direct'; direct();",
  'package.json': '{"scripts":{"test":"example","build":"example","start":"example"}}',
});
const find = (result, path) => result.findings.find((f) => f.path === path);

test('reuses DNA reverse links and caches indexes by analysis identity', () => {
  const { analysis } = sample();
  const index = getImpactIndex(analysis);
  assert.equal(getImpactIndex(analysis), index);
  assert.deepEqual(index.byPath.get('src/base.js').incoming.sort(), ['src/direct.js', 'src/other.js']);
});

test('finds direct and transitive dependents with shortest impact paths and tests', () => {
  const { analysis } = sample();
  const result = analyzeImpact(analysis, { targets: ['src/base.js'], scenario: 'signature', depth: 3 });
  assert.equal(result.metrics.direct, 2);
  assert.equal(result.metrics.indirect, 1);
  assert.equal(result.metrics.tests, 1);
  assert.equal(find(result, 'src/direct.js').priority, 'High');
  assert.deepEqual(find(result, 'src/outer.js').impactPath, ['src/base.js', 'src/direct.js', 'src/outer.js']);
  assert.equal(find(result, 'src/direct.test.js').relationship, 'test');
});

test('handles cycles, repeated targets, and missing files without duplicates', () => {
  const { analysis } = fixture({
    'a.js': "import './b'; export const a = 1;",
    'b.js': "import './a'; export const b = 2;",
    'c.js': "import './b';",
  });
  const result = analyzeImpact(analysis, { targets: ['a.js', 'a.js', 'missing.js', 'b.js'], depth: 6 });
  assert.deepEqual(result.targets, ['a.js', 'b.js']);
  assert.equal(new Set(result.findings.map((f) => f.path)).size, 3);
  assert.deepEqual(find(result, 'c.js').impactPath, ['b.js', 'c.js']);
  assert.deepEqual(reconstructPath('a', new Map([['a', 'b'], ['b', 'a']])), ['b', 'a']);
});

test('narrows direct symbol imports and marks further propagation uncertain', () => {
  const { analysis } = sample();
  const result = analyzeImpact(analysis, { targets: ['src/base.js'], symbol: 'first', depth: 3 });
  assert.equal(find(result, 'src/other.js'), undefined);
  assert.deepEqual(find(result, 'src/direct.js').relatedSymbols, ['first']);
  assert.equal(find(result, 'src/outer.js').confidence, 'low');
  assert.equal(analyzeImpact(analysis, { targets: ['src/base.js'], symbol: 'missing' }).symbol, '');
});

test('retains namespace and dynamic imports as uncertain symbol relationships', () => {
  const { analysis } = fixture({
    'base.js': 'export const value = 1;',
    'use.js': "import * as values from './base'; export const copy = values;",
    'dynamic.js': "export const load = () => import('./base');",
  });
  const result = analyzeImpact(analysis, { targets: ['base.js'], symbol: 'value' });
  assert.equal(find(result, 'use.js').confidence, 'low');
  assert.equal(find(result, 'dynamic.js').confidence, 'low');
});

test('respects depth, test inclusion and traversal limits', () => {
  const { analysis } = sample();
  const shallow = analyzeImpact(analysis, { targets: ['src/base.js'], depth: 1, includeTests: false });
  assert.equal(find(shallow, 'src/outer.js'), undefined);
  assert.equal(find(shallow, 'src/direct.test.js'), undefined);
  const many = fixture(Object.fromEntries([['base.js', 'export const x = 1;'],
    ...Array.from({ length: 40 }, (_, i) => ['file' + i + '.js', "import './base';"])]));
  const limited = analyzeImpact(many.analysis, { targets: ['base.js'], limit: 25 });
  assert.equal(limited.findings.length, 25);
  assert.equal(limited.truncated, true);
});

test('reports unresolved links and supports forward traversal', () => {
  const { analysis } = fixture({
    'a.js': "import './b'; import './missing';",
    'b.js': "import './c';",
    'c.js': 'export const c = 1;',
  });
  const result = analyzeImpact(analysis, { targets: ['a.js'] });
  assert.deepEqual(result.unresolved, [{ path: 'a.js', source: './missing' }]);
  assert.deepEqual(supportingFiles(analysis, ['a.js'], 10, 2), ['a.js', 'b.js', 'c.js']);
});

test('classifies scenarios and respects manual review priority', () => {
  assert.equal(classifyImpact({ distance: 1, relationship: 'dependent', scenario: 'internal' }).priority, 'Medium');
  assert.equal(classifyImpact({ distance: 1, relationship: 'dependent', scenario: 'delete' }).priority, 'High');
  const { analysis } = sample();
  const result = analyzeImpact(analysis, { targets: ['src/base.js'], critical: ['src/direct.js'] });
  assert.equal(find(result, 'src/direct.js').priority, 'Critical');
  assert.match(find(result, 'src/direct.js').reason, /Explicitly/);
});

test('builds bounded graph edges in impact direction', () => {
  const { analysis } = sample();
  const result = analyzeImpact(analysis, { targets: ['src/base.js'] });
  const graph = buildImpactGraph(result.findings);
  assert.ok(graph.edges.some((e) => e.from === 'file:src/base.js' && e.to === 'file:src/direct.js'));
  assert.ok(graph.edges.some((e) => e.to === 'file:src/direct.test.js' && e.inferred === false));
  const grouped = buildImpactGraph(Array.from({ length: 70 }, (_, i) => ({
    path: 'src/' + i + '.js', priority: 'Low', relationship: 'dependent', evidence: 'Imports a', impactPath: ['a', 'src/' + i + '.js'],
  })));
  assert.equal(grouped.nodes[0].group, true);
});

test('generates reproducible reports, commands and context selections', () => {
  const { analysis, files } = sample();
  const result = analyzeImpact(analysis, { targets: ['src/base.js'], symbol: 'first', scenario: 'export' });
  const checklist = buildVerification(result, analysis, files);
  assert.deepEqual(checklist.commands.map((c) => c.command), ['npm run build', 'npm run test']);
  assert.deepEqual(checklist.interfaces, [{ path: 'src/base.js', name: 'first' }]);
  assert.ok(checklistText(checklist).some((line) => line.includes('src/direct.test.js')));
  assert.ok(contextSelection(result, analysis).includes('src/base.js'));
  assert.match(impactReport(result, checklist), /Impact path: src\/base.js → src\/direct.js/);
});

test('prioritizes reviewed impact paths in Smart Context retrieval', () => {
  const { analysis, files } = sample();
  const index = buildSearchIndex(analysis, files);
  const results = searchContext(index, { task: 'review change', hints: ['src/other.js'], limit: 100 });
  assert.equal(results[0].path, 'src/other.js');
  assert.ok(results[0].reasons.some((r) => r.includes('another workspace')));
});

test('invalidates results when analysis or files change', () => {
  const { analysis, files } = sample();
  assert.equal(sameImpactSource({ analysis, files }, analysis, files), true);
  assert.equal(sameImpactSource({ analysis, files }, { ...analysis }, files), false);
  assert.equal(sameImpactSource({ analysis, files }, analysis, { ...files }), false);
});

test('worker returns results and reuses its initialized analysis', async () => {
  const { analysis } = sample(), messages = [];
  const previous = globalThis.self;
  try {
    globalThis.self = { postMessage: (message) => messages.push(message) };
    await import('../src/core/impact/impact.worker.js');
    self.onmessage({ data: { analysis, id: 1, options: { targets: ['src/base.js'] } } });
    self.onmessage({ data: { id: 2, options: { targets: ['src/direct.js'] } } });
    assert.equal(messages[0].type, 'result');
    assert.equal(messages[1].result.targets[0], 'src/direct.js');
  } finally {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  }
});
