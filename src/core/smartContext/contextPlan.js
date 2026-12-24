import { buildPromptBundle } from '../builders.js';
import { extractSkeleton } from '../skeleton.js';
import { estimateTokens } from '../tokenEstimator.js';
import { normalizeTask } from './retrieval.js';

function xmlText(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function contextContent(file, meta, task, mode = 'full') {
  if (mode === 'skeleton') {
    const skel = extractSkeleton(file.content, file.path);
    return skel.changed ? skel.text : file.content;
  }
  if (mode === 'summary' && meta) {
    return [
      '[Structural summary]',
      'Language: ' + meta.language,
      'Layer: ' + meta.classification,
      'Symbols: ' + (meta.symbols.map((s) => s.name + ' (' + s.kind + ', line ' + s.line + ')').join(', ') || 'none detected'),
      'Exports: ' + (meta.exports.join(', ') || 'none detected'),
      'Internal imports: ' + (meta.outgoing.join(', ') || 'none detected'),
      '[Source omitted in summary mode]',
    ].join('\n');
  }
  if (mode !== 'sections') return file.content;
  const terms = new Set(normalizeTask(task));
  const lines = file.content.split(/\r?\n/);
  const ranges = [];
  for (let i = 0; i < lines.length; i++) {
    if (!normalizeTask(lines[i]).some((word) => terms.has(word))) continue;
    const start = Math.max(0, i - 3), end = Math.min(lines.length, i + 4);
    const last = ranges.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else ranges.push({ start, end });
  }
  if (!ranges.length) return file.content;
  const included = ranges.reduce((n, r) => n + r.end - r.start, 0);
  if (included === lines.length) return file.content;
  return [
    '[Excerpt from ' + file.path + '; ' + (lines.length - included) + ' lines omitted]',
    ...ranges.flatMap(({ start, end }) => [
      '[Lines ' + (start + 1) + '–' + end + ']',
      ...lines.slice(start, end).map((line, i) => (start + i + 1) + ': ' + line),
    ]),
  ].join('\n');
}

export function buildSmartBundle({ files, analysis, paths, task = '', mode = 'full', format = 'xml',
  includeAgents = false, agentsMdText = '', packer = {}, tokenCounter = estimateTokens, metaByPath,
  perFileMode = {}, cacheFriendlyOrder = false }) {
  const meta = metaByPath || new Map((analysis?.files || []).map((f) => [f.path, f]));
  const prepared = Object.create(null);
  const skeletonPaths = [];
  for (const path of new Set(paths)) {
    if (files[path] && meta.has(path)) {
      const fileMode = perFileMode[path] || mode;
      if (fileMode === 'skeleton') skeletonPaths.push(path);
      prepared[path] = {
        ...files[path], content: contextContent(files[path], meta.get(path), task, fileMode),
      };
    }
  }
  const bundle = buildPromptBundle({ files: prepared, checkedPaths: Object.keys(prepared),
    packer: { ...packer, format, prependAgentsMd: includeAgents, skeletonMode: false, skeletonPaths: cacheFriendlyOrder ? skeletonPaths : [], cacheFriendlyOrder },
    agentsMdText, tokenCounter });
  const instruction = task.trim();
  let text = bundle.text;
  if (instruction) {
    if (format === 'xml') {
      const taskBlock = '<task>\n' + xmlText(instruction) + '\n</task>';
      text = text ? text.replace('<codebase_context>', '<codebase_context>\n' + taskBlock)
        : '<codebase_context>\n' + taskBlock + '\n</codebase_context>';
    } else text = '# Task\n\n' + instruction + (text ? '\n\n---\n\n' + text : '');
  }
  return { ...bundle, text, totalChars: text.length, totalTokens: tokenCounter(text) };
}

export function planContext({ recommendations, files, analysis, task, mode, format, includeAgents,
  agentsMdText, packer, tokenCounter = estimateTokens, budget, reserve = 0, overrides = {},
  perFileMode = {}, cacheFriendlyOrder = false }) {
  const options = { files, analysis, task, mode, format, includeAgents, agentsMdText, packer, tokenCounter,
    perFileMode, cacheFriendlyOrder,
    metaByPath: new Map(analysis.files.map((f) => [f.path, f])) };
  const unique = [...new Map(recommendations.map((r) => [r.path, r])).values()]
    .filter((r) => files[r.path]);
  const selected = new Set();
  const available = Math.max(0, budget - reserve);
  let estimated = buildSmartBundle({ ...options, paths: [] }).totalTokens;
  let dependencyCost = 0;
  const costs = new Map();
  function cost(path) {
    if (!costs.has(path)) {
      const one = buildSmartBundle({ ...options, paths: [path], task: '', includeAgents: false, tokenCounter: estimateTokens });
      costs.set(path, one.totalTokens);
    }
    return costs.get(path);
  }
  for (const rec of unique) {
    if (overrides[rec.path] === 'pin' || overrides[rec.path] === 'include') {
      selected.add(rec.path); estimated += cost(rec.path);
    }
  }
  for (const rec of unique) {
    if (selected.has(rec.path) || overrides[rec.path] === 'exclude') continue;
    const count = cost(rec.path);
    if (estimated + count > available) continue;
    if (rec.kind === 'dependency' && dependencyCost + count > available * 0.25) continue;
    selected.add(rec.path); estimated += count;
    if (rec.kind === 'dependency') dependencyCost += count;
  }
  let bundle = buildSmartBundle({ ...options, paths: [...selected] });
  // Reconcile wrapper and tokenizer differences using the actual output.
  for (const rec of [...unique].reverse()) {
    if (bundle.totalTokens <= available) break;
    if (!selected.has(rec.path) || ['pin', 'include'].includes(overrides[rec.path])) continue;
    selected.delete(rec.path);
    bundle = buildSmartBundle({ ...options, paths: [...selected] });
  }
  return { selected: [...selected], bundle, available, remaining: available - bundle.totalTokens,
    overBudget: bundle.totalTokens > available };
}
