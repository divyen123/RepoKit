import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFootprint, FOOTPRINT_STYLES, footprintBoxes } from '../src/core/handoff/footprint.js';
import { buildScopePlan, compareScope, saveStartingPoint, SCOPE_LEVELS } from '../src/core/handoff/scope.js';
import { buildGraph, buildMermaidDiagram, edgePath } from '../src/core/repository/graph.js';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';

const PROJECT = {
  'src/price.js': 'export const price = (n) => n * 2;\n',
  'src/cart.js': "import { price } from './price.js';\nexport const cart = (n) => price(n) + 1;\n",
  'src/page.js': "import { cart } from './cart.js';\nexport const page = () => cart(3);\n",
  'src/money.js': 'export const money = (n) => `$${n}`;\n',
  'src/login.js': 'export const login = () => true;\n',
  '.env': 'API_KEY=one\n',
};
const load = (contents) => Object.fromEntries(Object.entries(contents)
  .map(([path, content]) => [path, { path, content, size: content.length, secrets: [], isSecretFile: path === '.env' }]));
const analyze = (files) => analyzeRepository({ name: 'shop', files });

function footprint({ typed = 'src/price.js', protectedText = '', edits = null, unread = [], unreadNow = unread } = {}) {
  const before = load(PROJECT);
  const plan = buildScopePlan({ analysis: analyze(before), paths: Object.keys(before), typed, protectedText });
  const start = saveStartingPoint({ repository: 'shop', files: before, unread, plan, readAt: 1000 });
  const contents = { ...PROJECT, ...edits };
  for (const [path, content] of Object.entries(contents)) if (content === null) delete contents[path];
  const files = load(contents), analysis = analyze(files);
  const result = edits ? compareScope(start, { files, unread: unreadNow, analysis }) : null;
  const paths = [...Object.keys(files), ...unreadNow.map(([path]) => path)];
  return { entries: buildFootprint(start, result, paths), analysis, result };
}
const brief = (entries) => entries.map((e) => `${e.path} | ${e.label} | ${e.changed}`);
const AGENT = {
  'src/price.js': "import { money } from './money.js';\nexport const price = (n) => money(n * 3);\n",
  'src/money.js': 'export const money = (n) => `€${n}`;\n',
  'src/cart.js': `${PROJECT['src/cart.js']}// checked\n`,
  'src/login.js': 'export const login = () => false;\n',
  '.env': 'API_KEY=two\n',
};

test('every changed file is on the map, worst first, with its group in words', () => {
  const { entries, result } = footprint({ protectedText: '.env', edits: AGENT });
  assert.deepEqual(brief(entries), [
    '.env | Protected · Edited | true',
    'src/login.js | Outside the plan · Edited | true',
    'src/money.js | Linked · Edited | true',
    'src/cart.js | Predicted · Edited | true',
    'src/price.js | Planned · Edited | true',
    'src/page.js | Predicted · Not changed | false',
  ]);
  assert.deepEqual(entries.filter((e) => e.changed).map((e) => e.path), result.changes.map((c) => c.path));
  assert.ok(entries.every((e) => e.reason));
  assert.match(entries[2].reason, /Imported by src\/price\.js/);
});

test('every Scope Check group has a look of its own', () => {
  assert.deepEqual(Object.keys(FOOTPRINT_STYLES), SCOPE_LEVELS.map((level) => level.id));
  assert.equal(new Set(Object.values(FOOTPRINT_STYLES).map((style) => style.hex)).size, SCOPE_LEVELS.length);
});

test('before the agent runs, the map is the plan', () => {
  assert.deepEqual(brief(footprint({ typed: 'src/price.js\nsrc/discount.js\n*.sql', protectedText: '.env' }).entries), [
    'src/price.js | Planned · To change | false',
    'src/discount.js | Planned · New | false',
    'src/cart.js | Predicted · May change | false',
    'src/page.js | Predicted · May change | false',
  ]);
});

test('planned files left alone stay on the map, and a planned file never made says so', () => {
  const { entries } = footprint({ typed: 'src/price.js\nsrc/discount.js', edits: { 'src/login.js': '1\n' } });
  const of = (path) => entries.find((e) => e.path === path);
  assert.equal(of('src/price.js').label, 'Planned · Not changed');
  assert.equal(of('src/discount.js').label, 'Planned · Not created');
  assert.equal(of('src/login.js').changed, true);
});

test('a planned folder or pattern covers its files without adding a box for itself', () => {
  const folder = footprint({ typed: 'src', edits: { 'src/price.js': '1\n' } }).entries;
  assert.equal(folder.length, 5);
  assert.equal(folder.filter((e) => e.changed).length, 1);
  assert.ok(!folder.some((e) => e.path === 'src'));
  const gone = footprint({ typed: 'src/price.js', edits: { 'src/price.js': null } }).entries.filter((e) => e.path === 'src/price.js');
  assert.deepEqual(brief(gone), ['src/price.js | Planned · Deleted | true']);
});

test('deleted, moved and unread files get boxes although the analysis has none', () => {
  const { entries, analysis } = footprint({
    unread: [['logo.png', 10]], unreadNow: [['logo.png', 12]],
    edits: { 'src/login.js': null, 'src/money.js': null, 'lib/money.js': PROJECT['src/money.js'] },
  });
  const of = (path) => entries.find((e) => e.path === path);
  assert.equal(of('src/login.js').note, 'Deleted');
  assert.equal(of('lib/money.js').note, 'Moved from src/money.js');
  assert.equal(of('src/money.js'), undefined);
  assert.match(of('logo.png').note, /compared by size/);
  const graph = buildGraph(analysis, 'folders', [], 80, '', footprintBoxes(entries));
  for (const path of ['src/login.js', 'lib/money.js', 'logo.png']) assert.ok(graph.nodes.some((n) => n.id === `file:${path}`), path);
});

test('changed files leave their folder box, keep their lines, and come first', () => {
  const { entries, analysis } = footprint({ protectedText: '.env', edits: AGENT });
  const graph = buildGraph(analysis, 'folders', [], 80, '', footprintBoxes(entries));
  assert.deepEqual(graph.nodes.slice(0, 6).map((n) => n.id), entries.map((e) => `file:${e.path}`));
  const lines = graph.edges.map((e) => `${e.from} ${e.to}`);
  assert.ok(lines.includes('file:src/price.js file:src/money.js'));
  assert.ok(!lines.some((line) => line.includes('login')));
});

test('unchanged files take at most half the map, changed ones are never held back', () => {
  const make = (n, changed) => Array.from({ length: n }, (_, i) => ({ path: `${changed ? 'c' : 'u'}${i}.js`, changed }));
  assert.equal(footprintBoxes([...make(5, true), ...make(100, false)], 80).length, 40);
  assert.equal(footprintBoxes([...make(60, true), ...make(100, false)], 80).length, 60);
});

test('when the map is full, the worst changes are the ones kept', () => {
  const files = load(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/f${i}.js`, `export const a = ${i};`])));
  const pinned = Array.from({ length: 30 }, (_, i) => `src/f${29 - i}.js`);
  const graph = buildGraph(analyze(files), 'folders', [], 10, '', pinned);
  assert.equal(graph.nodes.length, 10);
  assert.deepEqual(graph.nodes.slice(0, 9).map((n) => n.id), pinned.slice(0, 9).map((path) => `file:${path}`));
  assert.equal(graph.fileKeys.get('src/f0.js'), 'overflow');
  const focused = buildGraph(analyze(files), 'folders', [], 10, 'src/f0.js', pinned);
  assert.equal(focused.fileKeys.get('src/f0.js'), 'file:src/f0.js');
});

test('two files with the same name are told apart by folder', () => {
  const files = load({ 'a/index.js': '1', 'b/index.js': '2', 'b/other.js': '3' });
  const graph = buildGraph(analyze(files), 'folders', [], 80, '', ['a/index.js', 'b/index.js', 'b/other.js']);
  assert.deepEqual(graph.nodes.map((n) => n.label), ['a/index.js', 'b/index.js', 'other.js']);
});

test('without pinned files the graph is what it was', () => {
  const analysis = analyze(load(PROJECT));
  for (const mode of ['folders', 'architecture', 'files', 'packages']) {
    assert.deepEqual(buildGraph(analysis, mode, [], 80, '', []), buildGraph(analysis, mode));
  }
  assert.deepEqual(buildGraph(analysis, 'folders').nodes.map((n) => [n.label, n.count]), [['(root)', 1], ['src', 5]]);
  assert.doesNotMatch(buildMermaidDiagram(buildGraph(analysis, 'files')), /style/);
});

test('the copied diagram keeps full paths, groups and colors', () => {
  const { entries, analysis } = footprint({ protectedText: '.env', edits: AGENT });
  const graph = buildGraph(analysis, 'folders', [], 80, '', footprintBoxes(entries));
  const text = buildMermaidDiagram(graph, 'folders', new Map(entries.map((e) => [`file:${e.path}`, e])));
  assert.match(text, /n1\["src\/login\.js · Outside the plan · Edited"\]/);
  assert.match(text, new RegExp(`style n1 stroke:${FOOTPRINT_STYLES.outside.hex},stroke-width:3px`));
  assert.match(text, new RegExp(`style n5 stroke:${FOOTPRINT_STYLES.predicted.hex},stroke-dasharray:4 3`));
  assert.ok(text.indexOf('-->') < text.indexOf('style'));
});

test('a line goes around the boxes it passes', () => {
  const box = (column, row) => ({ x: column * 220 + 20, y: row * 98 + 20 });
  const heights = (path) => path.match(/-?[\d.]+ -?[\d.]+/g).map((pair) => Number(pair.split(' ')[1]));
  const widths = (path) => path.match(/-?[\d.]+ -?[\d.]+/g).map((pair) => Number(pair.split(' ')[0]));
  assert.ok(heights(edgePath(box(0, 1), box(2, 1))).every((y) => y <= 118), 'same row: above the boxes');
  assert.ok(widths(edgePath(box(1, 0), box(1, 2))).every((x) => x >= 430), 'same column: beside the boxes');
  assert.match(edgePath(box(0, 0), box(1, 0)), /^M 210 52 Q/);
});
