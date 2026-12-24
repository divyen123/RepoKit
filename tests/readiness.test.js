import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';
import { evaluateRules } from '../src/core/readiness/rules.js';
import { classifyScore, improvementPlan, remediationPrompt, reportJson, reportMarkdown, runAudit, scoreRules, simulateScore } from '../src/core/readiness/audit.js';
import { sameAuditSource } from '../src/core/readiness/lifecycle.js';

function fixture(contents = {}) {
  const files = Object.fromEntries(Object.entries(contents).map(([path, content]) => [path, { path, content, size: content.length }]));
  const analysis = analyzeRepository({ name: 'sample', files });
  return { name: 'sample', files, analysis, timestamp: '2026-01-01T00:00:00.000Z' };
}
const byId = (rules, id) => rules.find((r) => r.id === id);
const synthetic = (id, category, status, weight = 1) => ({ id, category, status, weight, confidence: 'high',
  title: id, remediation: 'Review ' + id, paths: [], effort: 'Small' });

test('weights categories and distinguishes unassessed capacity', () => {
  const score = scoreRules([synthetic('a', 'structure', 'pass'), synthetic('b', 'docs', 'fail'),
    synthetic('c', 'privacy', 'not assessed')]);
  assert.equal(score.score, 42.9);
  assert.equal(score.coverage, 63.6);
  assert.equal(score.provisional, true);
  assert.equal(score.categories.find((c) => c.id === 'privacy').percentage, null);
});

test('excludes not-applicable rules and awards half credit for warnings', () => {
  const score = scoreRules([synthetic('a', 'docs', 'pass', 2), synthetic('b', 'docs', 'warning', 2),
    synthetic('c', 'docs', 'not applicable', 50)]);
  assert.equal(score.score, 75);
  assert.equal(score.coverage, 100);
  assert.equal(score.available, 20);
});

test('withholds scores with insufficient coverage and classifies thresholds', () => {
  const score = scoreRules([synthetic('a', 'docs', 'pass'), synthetic('b', 'docs', 'not assessed', 9)]);
  assert.equal(score.score, null);
  assert.equal(score.coverage, 10);
  assert.equal(classifyScore(90), 'Excellent preparedness');
  assert.equal(classifyScore(74), 'Needs improvement');
});

test('empty repositories are not assessed', () => {
  const audit = runAudit(fixture());
  assert.equal(audit.score, null);
  assert.equal(audit.coverage, 0);
  assert.equal(audit.counts['not assessed'], audit.rules.length);
});

test('small repositories do not require complex source organization', () => {
  const data = fixture({ 'src/index.js': 'export const value = 1;' });
  const rules = evaluateRules(data.analysis, data.files);
  assert.equal(byId(rules, 'STR03').status, 'not applicable');
  assert.equal(byId(rules, 'DOC01').status, 'fail');
  assert.equal(byId(rules, 'AI01').status, 'fail');
  assert.equal(byId(rules, 'TST03').status, 'not applicable');
});

test('uses documentation and instructions as data and detects test discoverability', () => {
  const data = fixture({
    'README.md': '# Project\nA useful project for organizing tasks in a shared workspace.\n## Setup\nRun npm install.\n## Usage examples\nnpm run dev\n## Architecture',
    'AGENTS.md': '# Instructions\nUse coding conventions. Run npm test. Describe module architecture.',
    'package.json': '{"scripts":{"test":"example"}}',
    'src/board.js': 'export function board() { return 1; }',
    'src/board.test.js': "import { board } from './board';",
    'vitest.config.js': 'export default {};',
  });
  const rules = evaluateRules(data.analysis, data.files);
  for (const id of ['DOC01', 'DOC02', 'DOC03', 'DOC04', 'DOC05', 'DOC06', 'AI01', 'AI02', 'AI03', 'TST01', 'TST02', 'TST03', 'TST04']) {
    assert.equal(byId(rules, id).status, 'pass', id);
  }
  assert.equal(byId(rules, 'PRV00').status, 'not assessed');
});

test('unsupported languages leave static dependency checks unassessed', () => {
  const data = fixture({ 'main.py': 'print("hello")', 'tests/test_main.py': 'def test_main(): pass' });
  const rules = evaluateRules(data.analysis, data.files);
  assert.equal(byId(rules, 'STR01').status, 'pass');
  assert.equal(byId(rules, 'STR04').status, 'not assessed');
  assert.equal(byId(rules, 'TST04').status, 'not assessed');
});

test('context checks identify duplicates and generated paths without size penalties', () => {
  const data = fixture({ 'src/a.js': 'export const n = 1;', 'src/b.js': 'export const n = 1;',
    'generated/c.js': 'export const c = 2;' });
  const rules = evaluateRules(data.analysis, data.files, ['dist']);
  assert.equal(byId(rules, 'CTX02').status, 'warning');
  assert.equal(byId(rules, 'CTX03').status, 'warning');
  assert.equal(byId(rules, 'CTX01').status, 'pass');
});

test('simulation and improvement ordering do not mutate the actual audit', () => {
  const rules = [synthetic('a', 'docs', 'fail'), synthetic('b', 'docs', 'warning')];
  const before = scoreRules(rules);
  const after = simulateScore(rules, ['a']);
  assert.ok(after.score > before.score);
  assert.equal(rules[0].status, 'fail');
  assert.deepEqual(improvementPlan(rules), improvementPlan(rules));
});

test('reports include methodology and limitations without copying source text', () => {
  const audit = runAudit(fixture({ 'src/main.js': 'export const marker = "UNIQUE_SOURCE_MARKER";' }));
  const json = reportJson(audit), markdown = reportMarkdown(audit), prompt = remediationPrompt(audit);
  assert.equal(JSON.parse(json).version, audit.version);
  for (const output of [json, markdown, prompt]) assert.ok(!output.includes('UNIQUE_SOURCE_MARKER'));
  assert.match(markdown, /Assessment coverage/);
  assert.match(markdown, /Methodology/);
  assert.match(markdown, /Limitations/);
});

test('audit source identity changes invalidate results', () => {
  const data = fixture({ 'main.js': 'export const x = 1;' });
  const source = { ...data, patternKey: '[]' };
  assert.equal(sameAuditSource(source, data.analysis, data.files, data.name, '[]'), true);
  assert.equal(sameAuditSource(source, data.analysis, {}, data.name, '[]'), false);
  assert.equal(sameAuditSource(source, data.analysis, data.files, data.name, '["src"]'), false);
  assert.equal(sameAuditSource(source, null, data.files, data.name, '[]'), false);
});
