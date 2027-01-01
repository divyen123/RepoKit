import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addedLines, compareCoverage, coverageLines, coverageSummary } from '../src/core/diffCoverage.js';

const diff = [
  'diff --git a/src/test file.js b/src/test file.js', '--- a/src/test file.js', '+++ b/src/test file.js',
  '@@ -1,2 +1,3 @@', ' first', '-removed', '+new-private', '+++ value', '@@ -6 +7 @@ function', '-old', '+new',
  '\\ No newline at end of file', '--- a/gone', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone',
  '--- /dev/null', '+++ b/src/added.js', '@@ -0,0 +1 @@', '+added',
].join('\r\n');

test('new-side line numbers handle multiple files, deleted lines, whitespace and header-like text in the diff', () => {
  const changes = addedLines(diff);
  assert.deepEqual([...changes.keys()], ['src/test file.js', 'src/added.js']);
  assert.deepEqual([...changes.get('src/test file.js')], [[2, 'new-private'], [3, '++ value'], [7, 'new']]);
});

test('LCOV merges repeated records and distinguishes no measurements from misses', () => {
  const report = 'SF:C:\\work\\src\\test file.js\nDA:2,0\nDA:2,2\nDA:7,0,checksum\nend_of_record\n';
  const result = compareCoverage(diff, report);
  assert.deepEqual(result.summary, { covered: 1, missed: 1, unknown: 2, percent: 50 });
  assert.equal(result.files[1].note, 'File missing from report');
  assert.doesNotMatch(coverageSummary(result), /new-private|checksum|C:/);
  assert.equal(compareCoverage(diff, report + report.replace('work', 'other')).files[0].note, 'Ambiguous path');
});

test('Istanbul counts statement start lines and exact paths win over suffix matches', () => {
  const item = { statementMap: { 0: { start: { line: 1 } } }, s: { 0: 0 } };
  const result = compareCoverage(diff, JSON.stringify({ 'src/added.js': item, 'other/src/added.js': { ...item, s: { 0: 4 } } }));
  assert.equal(result.summary.missed, 1);
  assert.equal(result.summary.percent, 0);
  assert.equal(compareCoverage(diff, 'SF:no-match.js\nDA:2,1').summary.percent, null);
});

test('bad inputs and incomplete hunks give a clear error', () => {
  for (const text of ['', 'bad', diff.slice(0, -6), '--- a/a\n+++ b/a\n@@ -1 +1 @@\n-deleted']) assert.throws(() => addedLines(text));
  for (const text of ['DA:1,2', 'SF:a\nDA:1,-1', '{', '{}', 'x'.repeat(512001)]) assert.throws(() => coverageLines(text));
});
