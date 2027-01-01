import { hideSecrets } from '../helper/requests.js';
import { matchFile, readPlace } from '../page/files.js';

const eligible = (path) => !/(^|\/)(?:\.env(?:\..*)?|node_modules|vendor|\.git)(?:\/|$)/i.test(path);

// Read locations only. Messages, arguments, host names and query strings can contain private data.
function location(line) {
  const python = line.match(/^\s*File "([^"]+)", line (\d+)/);
  if (python) return { file: python[1], line: Number(python[2]) };
  const value = line.trim().replace(/^at\s+(?:async\s+)?/, '').replace(/\)$/, '');
  const start = Math.max(value.lastIndexOf('('), value.lastIndexOf('@http'), value.lastIndexOf('@file:'));
  const place = readPlace(value.slice(start + 1));
  if (!place?.line) return null;
  let file = place.file.replace(/\\/g, '/').split(/[?#]/)[0].replace(/^(?:file|https?|webpack(?:-internal)?):\/\/[^/]*\//i, '');
  try { file = decodeURI(file); } catch { return null; }
  if (!eligible(file) || !/\.[a-z0-9]{1,12}$/i.test(file)) return null;
  return { ...place, file };
}

export function traceFrames(text, analysis, files) {
  const paths = analysis.files.map((f) => f.path).filter((path) => eligible(path) && typeof files[path]?.content === 'string');
  const frames = [], seen = new Set();
  for (const row of text.slice(0, 32000).split('\n')) {
    const place = location(row);
    if (!place) continue;
    const { file, line, column } = place;
    let path;
    try { path = matchFile(paths, file); } catch { continue; }
    const leaf = file.split('/').pop();
    const options = path ? [path] : paths.filter((p) => p === leaf || p.endsWith('/' + leaf));
    const key = [file, line, column].join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    frames.push({ key, leaf, line, column, path, options });
    if (frames.length === 30) break;
  }
  return frames;
}

export function inspectFrame(frame, analysis, files) {
  const meta = analysis.files.find((f) => f.path === frame.path);
  if (!meta) return null;
  const lines = files[frame.path].content.split(/\r?\n/);
  const valid = frame.line <= lines.length;
  const symbol = valid && meta.symbols.filter((s) => s.line <= frame.line).sort((a, b) => b.line - a.line)[0];
  const first = Math.max(frame.line - 3, 1);
  const excerpt = valid ? lines.slice(first - 1, frame.line + 3).map((line, i) => ({
    line: first + i, text: hideSecrets(line).slice(0, 240),
  })) : [];
  return { excerpt, symbol, tests: meta.relatedTests.filter(eligible), imports: meta.outgoing.filter(eligible), callers: meta.incoming.filter(eligible) };
}

export function debugDraft(text, frames, analysis, files) {
  const matched = frames.filter((f) => f.path);
  const kind = text.match(/\b(?:Type|Reference|Range|Syntax|Assertion|Value|Runtime|Key|Index|Name|Attribute|Import|URI|Aggregate)?Error\b/)?.[0] || 'error';
  const paths = new Set(), tests = new Set();
  const locations = matched.map((frame) => {
    paths.add(frame.path);
    const { symbol, tests: related, excerpt } = inspectFrame(frame, analysis, files);
    for (const test of related) tests.add(test);
    const hint = symbol ? ` near ${symbol.name}` : excerpt.length ? '' : ' (line outside this version)';
    return `- ${frame.path}:${frame.line}${frame.column ? ':' + frame.column : ''}${hint}`;
  });
  return {
    task: [`Debug the ${kind} in this call stack. Trace the cause, suggest a minimal fix and add a regression test.`,
      ...locations, ...(tests.size ? ['Related tests', ...[...tests].slice(0, 8)] : [])].join('\n'),
    paths: [...new Set([...paths, ...[...tests].slice(0, 8)])],
  };
}
