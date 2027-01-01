import { MAX_FILE_BYTES } from './ignoreRules.js';

const clean = (path) => path.trim().replace(/\\/g, '/').replace(/^\.\//, '');
const valid = (count) => Number.isSafeInteger(count) && count >= 0;

function checkInput(text) {
  if (!text || text.length > MAX_FILE_BYTES || !text.trim() || text.includes('\0') || new TextEncoder().encode(text).length > MAX_FILE_BYTES) {
    throw new Error('Use non-empty text files up to 500 KB each.');
  }
}

/** Consume hunk line counts so an inserted line starting with ++ cannot become a file header. */
export function addedLines(text) {
  checkInput(text);
  const files = new Map();
  let path = '', next = 0, before = 0, after = 0, header = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('\\ No newline')) continue;
    if (before || after) {
      if (line.startsWith(' ')) { before--; after--; next++; }
      else if (line.startsWith('-')) before--;
      else if (line.startsWith('+')) {
        if (!files.has(path)) files.set(path, new Map());
        if (files.get(path).has(next)) throw new Error('Overlapping additions. Use a diff for a single revision.');
        files.get(path).set(next++, line.slice(1));
        after--;
      } else throw new Error('Incomplete diff hunk. Include all context lines.');
      if (before < 0 || after < 0) throw new Error('Line counts do not match the diff.');
    } else if (line.startsWith('diff --git ')) { path = ''; header = false; }
    else if (line.startsWith('--- ')) header = true;
    else if (header && line.startsWith('+++ ')) {
      path = clean(line.slice(4).split('\t')[0]).replace(/^b\//, '');
      header = false;
      if (path.startsWith('"')) throw new Error('Use git -c core.quotePath=false diff for filenames with non-ASCII characters.');
    } else if (line.startsWith('@@')) {
      const match = line.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!path || !match) throw new Error('Use a unified Git diff with file headers.');
      before = Number(match[1] ?? 1);
      next = Number(match[2]);
      after = Number(match[3] ?? 1);
      if (![before, next, after].every(valid) || (after && (!next || path === '/dev/null'))) throw new Error('Invalid diff range.');
    }
  }
  if (before || after) throw new Error('The diff ends inside a hunk.');
  if (!files.size) throw new Error('No added lines found. Include the +++ file headers and @@ ranges.');
  return files;
}

export function coverageLines(text) {
  checkInput(text);
  const files = new Map();
  const record = (file, line, hits) => {
    if (!file || !valid(line) || line < 1 || !valid(hits)) throw new Error('Invalid coverage line or hit count.');
    if (!files.has(file)) files.set(file, new Map());
    const lines = files.get(file);
    lines.set(line, Math.max(hits, lines.get(line) || 0));
  };
  if (text.trimStart().startsWith('{')) {
    let json;
    try { json = JSON.parse(text); } catch { throw new Error('Cannot read coverage JSON. Use an Istanbul coverage-final.json file.'); }
    for (const [path, item] of Object.entries(json)) {
      if (!item?.statementMap || !item.s) throw new Error('Expected Istanbul statement maps and counts.');
      const file = clean(typeof item.path === 'string' ? item.path : path);
      for (const [id, span] of Object.entries(item.statementMap)) record(file, span?.start?.line, item.s[id]);
    }
  } else {
    let file = '';
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('SF:')) file = clean(line.slice(3));
      if (line === 'end_of_record') file = '';
      if (!line.startsWith('DA:')) continue;
      const match = line.match(/^DA:(\d+),(\d+)(?:,.*)?$/);
      if (!match) throw new Error('Invalid LCOV line data.');
      record(file, Number(match[1]), Number(match[2]));
    }
  }
  if (!files.size) throw new Error('No measured lines. Use LCOV with SF and DA records or Istanbul coverage-final.json.');
  return files;
}


// Match absolute runner paths by complete path segments. An ambiguous suffix must never count as a hit.
function indexPaths(paths, needed) {
  const suffixes = new Map();
  for (const path of paths) {
    const segments = path.split('/');
    for (let i = Math.max(0, segments.length - 80); i < segments.length; i++) {
      const suffix = segments.slice(i).join('/');
      if (needed.has(suffix)) suffixes.set(suffix, suffixes.has(suffix) ? null : path);
    }
  }
  return suffixes;
}

export function compareCoverage(diff, report) {
  const added = addedLines(diff), coverage = coverageLines(report);
  const bySuffix = indexPaths(coverage.keys(), added);
  const summary = { covered: 0, missed: 0, unknown: 0 };
  const files = [];
  for (const [path, additions] of added) {
    const match = coverage.has(path) ? path : bySuffix.get(path);
    const measured = match && coverage.get(match);
    const lines = [];
    for (const [line, text] of additions) {
      const hits = measured?.get(line);
      const status = hits === undefined ? 'unknown' : hits === 0 ? 'missed' : 'covered';
      summary[status]++;
      lines.push({ line, text, hits, status });
    }
    files.push({ path, lines, note: match ? '' : match === null ? 'Ambiguous path' : 'File missing from report' });
  }
  const measured = summary.covered + summary.missed;
  return { summary: { ...summary, percent: measured ? Math.round(summary.covered * 100 / measured) : null }, files };
}

export function coverageSummary({ summary, files }) {
  return JSON.stringify({ summary, files: files.map(({ path, lines, note }) => ({
    path, note, lines: lines.map(({ line, status, hits }) => ({ line, status, hits })),
  })) }, null, 2);
}
