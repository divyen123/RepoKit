import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRepository, eligibleRecords } from '../src/core/repository/repositoryAnalyzer.js';
import { analyzeSource, readStaticConfig, readViteAliases } from '../src/core/repository/sourceAnalysis.js';
import { detectLanguage, classifyFile, detectFrameworks } from '../src/core/repository/languages.js';
import { findCycles } from '../src/core/repository/findings.js';
import { createResolver, collectAliases } from '../src/core/repository/resolution.js';
import { createAnalysisCache } from '../src/core/repository/analysisCache.js';
import { buildGraph, findCycleSets } from '../src/core/repository/graph.js';

function files(contents) {
  return Object.entries(contents).map(([path, content]) => ({ path, content, size: new TextEncoder().encode(content).length }));
}

test('detects languages, architecture and declared frameworks', () => {
  assert.equal(detectLanguage('src/App.tsx'), 'TSX');
  assert.equal(detectLanguage('main.py'), 'Python');
  assert.equal(classifyFile('src/api/users.ts'), 'Backend');
  assert.equal(classifyFile('src/user.test.ts'), 'Test');
  assert.deepEqual(detectFrameworks([{ name: 'react' }, { name: 'vite' }]), ['React', 'Vite']);
});

test('extracts imports, symbols, exports and static routes from syntax trees', () => {
  const parsed = analyzeSource(
    "import React, { useState } from 'react'; export { value } from './value'; " +
    "const data = require('./data'); const lazy = import('./lazy'); " +
    "export function App() { return <div /> } export class Example {} router.get('/items', handler);",
    'src/App.tsx',
  );
  assert.deepEqual(new Set(parsed.imports.map((i) => i.source)), new Set(['react', './value', './data', './lazy']));
  assert.deepEqual(new Set(parsed.exports), new Set(['value', 'App', 'Example']));
  assert.ok(parsed.symbols.some((s) => s.name === 'App' && s.kind === 'Component'));
  assert.ok(parsed.symbols.some((s) => s.name === 'Example' && s.kind === 'Class'));
  assert.deepEqual(parsed.routes, [{ method: 'GET', path: '/items' }]);
  assert.deepEqual(analyzeSource('module.exports = function run() {}', 'index.cjs').exports, ['default']);
});

test('resolves extensions, indexes, aliases and missing imports', () => {
  const resolve = createResolver(['src/lib/index.ts', 'src/value.ts', 'src/App.ts'], [
    { pattern: '@/*', targets: ['src/*'], base: '', scope: '' },
  ]);
  assert.deepEqual(resolve('src/App.ts', './lib'), { kind: 'internal', target: 'src/lib/index.ts' });
  assert.equal(resolve('src/App.ts', '@/value').target, 'src/value.ts');
  assert.equal(resolve('src/App.ts', './value.js').target, 'src/value.ts');
  assert.equal(resolve('src/App.ts', './missing').kind, 'unresolved');
  assert.equal(resolve('src/App.ts', '@scope/pkg/sub').target, '@scope/pkg');
  assert.equal(resolve('src/App.ts', 'node:fs').kind, 'builtin');
});

test('reads static aliases without evaluating configuration', () => {
  const records = files({
    'tsconfig.json': '{"compilerOptions":{"baseUrl":"src","paths":{"@/*":["*"]}}}',
    'vite.config.ts': "import path from 'node:path'; export default defineConfig({ resolve: { alias: { '~': path.resolve(__dirname, 'src') } } });",
  });
  const aliases = collectAliases(records, readStaticConfig, readViteAliases);
  const resolve = createResolver(['src/value.ts'], aliases);
  assert.equal(resolve('main.ts', '@/value').target, 'src/value.ts');
  assert.equal(resolve('main.ts', '~/value').target, 'src/value.ts');
  assert.equal(readStaticConfig('process.exit()'), null);
});

test('reports cycles, unresolved imports, metadata and metrics', () => {
  const input = files({
    'package.json': '{"name":"demo","dependencies":{"react":"^19"}}',
    'src/App.tsx': "import './b'; import './missing'; export function App(){return <div/>}",
    'src/b.ts': "import './App'; export const value = 1;",
    'src/App.test.tsx': "import './App';",
    'schema.prisma': 'model Task {\n id Int @id\n}',
    'readme.md': '# Demo',
  });
  const result = analyzeRepository({ name: 'demo', files: input });
  assert.equal(result.metrics.files, 6);
  assert.equal(result.metrics.folders, 1);
  assert.equal(result.metrics.internal, 3);
  assert.equal(result.metrics.tests, 1);
  assert.equal(result.metrics.coverage, 50);
  assert.deepEqual(result.frameworks, ['React']);
  assert.equal(result.models[0].name, 'Task');
  assert.equal(result.unresolved[0].source, './missing');
  assert.ok(result.findings.some((f) => f.type === 'Circular dependency'));
  assert.ok(result.findings.some((f) => f.type === 'Unresolved import'));
  assert.deepEqual(result.files.find((f) => f.path === 'src/App.tsx').relatedTests, ['src/App.test.tsx']);
  assert.equal(result.fingerprint, analyzeRepository({ name: 'demo', files: [...input].reverse() }).fingerprint);
});

test('malformed files and unsupported dynamic imports produce warnings', () => {
  const result = analyzeRepository({ files: files({
    'bad.ts': 'export const = ;',
    'dynamic.js': 'import(variable);',
    'other.py': 'print("hi")',
  }) });
  assert.equal(result.files.find((f) => f.path === 'bad.ts').analysis, 'failed');
  assert.equal(result.files.find((f) => f.path === 'other.py').analysis, 'metadata');
  assert.ok(result.warnings.length >= 2);
});

test('filters ignored, binary, oversized and nonrelative files', () => {
  const input = [...files({ 'src/a.js': '', 'node_modules/x.js': '', 'image.png': '', '../outside.js': '' }),
    { path: 'large.js', size: 512001, content: '' }];
  assert.deepEqual(eligibleRecords(input, ['node_modules']).map((f) => f.path), ['src/a.js']);
});

test('cache invalidates on file identity, repository name and ignore patterns', () => {
  const cache = createAnalysisCache(), input = {};
  cache.set(input, 'repo', '[]', { value: 1 });
  assert.deepEqual(cache.get(input, 'repo', '[]'), { value: 1 });
  assert.equal(cache.get({}, 'repo', '[]'), null);
  assert.equal(cache.get(input, 'other', '[]'), null);
  assert.equal(cache.get(input, 'repo', '["src"]'), null);
});

test('graph groups actual edges and respects rendering limits', () => {
  const result = analyzeRepository({ files: files({
    'src/App.jsx': "import './utils/a'; import 'react';",
    'src/utils/a.js': 'export const a = 1;',
  }) });
  const grouped = buildGraph(result, 'architecture');
  assert.equal(grouped.edges.length, 1);
  const packages = buildGraph(result, 'packages');
  assert.ok(packages.nodes.some((n) => n.id === 'package:react'));
  assert.equal(packages.edges.length, 1);
  const limited = buildGraph(result, 'files', [], 2);
  assert.ok(limited.nodes.length <= 2);
});

test('cycle detection handles self links and long chains', () => {
  const paths = Array.from({ length: 3000 }, (_, i) => String(i));
  const edges = paths.slice(1).map((to, i) => ({ from: String(i), to }));
  edges.push({ from: '2999', to: '2998' }, { from: '0', to: '0' });
  const cycles = findCycles(paths, edges);
  assert.ok(cycles.some((c) => c.length === 1 && c[0] === '0'));
  assert.ok(cycles.some((c) => c.includes('2998') && c.includes('2999')));
});

test('circular imports found by the analyzer reach the graph', () => {
  const analysis = analyzeRepository({ files: files({
    'src/a.js': "import './b.js';",
    'src/b.js': "import './a.js';",
    'src/c.js': "import './a.js';",
  }) });
  const cycles = findCycleSets(analysis, buildGraph(analysis, 'files'));
  assert.deepEqual(cycles.map((c) => c.files), [['src/a.js', 'src/b.js']]);
  assert.deepEqual([...cycles[0].nodeIds], ['file:src/a.js', 'file:src/b.js']);
  assert.equal(analysis.findings.filter((f) => f.type === 'Circular dependency').length, 1);
});

test('detects framework routes and model declarations without executing files', () => {
  const result = analyzeRepository({ files: files({
    'app/api/items/route.ts': 'export function GET() { return null }',
    'src/models/item.ts': 'mongoose.model("Item", schema);',
    'src/models/user.ts': '@Entity() export class User {}',
  }) });
  assert.ok(result.routes.some((r) => r.method === 'GET' && r.path === '/api/items'));
  assert.deepEqual(new Set(result.models.map((m) => m.name)), new Set(['Item', 'User']));
});

test('resolves scoped compiler mappings relative to their configuration', () => {
  const configs = files({
    'packages/a/tsconfig.json': '{"compilerOptions":{"baseUrl":"src","paths":{"@local/*":["*"]}}}',
  });
  const resolve = createResolver(['packages/a/src/value.ts'], collectAliases(configs, readStaticConfig, readViteAliases));
  assert.equal(resolve('packages/a/main.ts', '@local/value').target, 'packages/a/src/value.ts');
  assert.equal(resolve('packages/b/main.ts', '@local/value').kind, 'external');
});
