import { estimateTokens } from '../tokenEstimator.js';

const STOP = new Set('a an and are as at be by can code do for from how i in into is it of on or our that the this to up use we with add fix improve review implement refactor'.split(' '));
const SHORT = { cfg: 'config', configs: 'config', util: 'utility', utils: 'utility', db: 'database', ui: 'interface', funcs: 'function', ts: 'typescript', js: 'javascript', docs: 'documentation', tests: 'test' };
export const TASK_CATEGORIES = ['Bug fixing', 'Feature implementation', 'Refactoring', 'Testing', 'Performance optimization', 'Documentation', 'Architecture understanding', 'Custom task'];

export const RECIPES = [
  { name: 'API development', category: 'Feature implementation', task: 'Implement an API endpoint', depth: 2 },
  { name: 'Frontend components', category: 'Feature implementation', task: 'Develop a frontend component', depth: 1 },
  { name: 'Database debugging', category: 'Bug fixing', task: 'Debug database behavior', depth: 2 },
  { name: 'Test generation', category: 'Testing', task: 'Add tests for a module', depth: 1 },
  { name: 'Documentation', category: 'Documentation', task: 'Update project documentation', depth: 1 },
];

export function normalizeTask(text) {
  return String(text || '').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
    .split(/[^a-z0-9]+/).filter((word) => word && !STOP.has(word))
    .map((word) => SHORT[word] || word);
}

export function suggestCategory(task) {
  const text = String(task || '').toLowerCase();
  if (/\b(test|tests|spec|coverage)\b/.test(text)) return 'Testing';
  if (/\b(document|documentation|readme|docs)\b/.test(text)) return 'Documentation';
  if (/\b(performance|slow|optimize|latency)\b/.test(text)) return 'Performance optimization';
  if (/\b(refactor|restructure)\b/.test(text)) return 'Refactoring';
  if (/\b(architecture|understand|structure)\b/.test(text)) return 'Architecture understanding';
  if (/\b(bug|fix|debug|error)\b/.test(text)) return 'Bug fixing';
  if (/\b(add|implement|feature|develop)\b/.test(text)) return 'Feature implementation';
  return 'Custom task';
}

export function buildSearchIndex(analysis, files, progress = () => {}) {
  const docs = [], frequencies = new Map();
  const routePaths = new Set(analysis.routes.map((r) => r.file));
  const modelPaths = new Set(analysis.models.map((m) => m.file));
  let totalLength = 0;
  for (const meta of analysis.files) {
    const file = files[meta.path];
    if (!file || typeof file.content !== 'string') continue;
    const pathWords = normalizeTask(meta.path);
    const symbolWords = normalizeTask(meta.symbols.map((s) => s.name).join(' ') + ' ' + meta.exports.join(' '));
    const words = normalizeTask(file.content);
    const counts = new Map();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    for (const word of counts.keys()) frequencies.set(word, (frequencies.get(word) || 0) + 1);
    docs.push({ path: meta.path, pathWords, symbolWords, counts, length: words.length,
      classification: meta.classification, test: meta.test, incoming: meta.incoming,
      outgoing: meta.outgoing, relatedTests: meta.relatedTests, symbols: meta.symbols,
      route: routePaths.has(meta.path), model: modelPaths.has(meta.path), related: [],
      tokens: file.tokenCount ?? estimateTokens(file.content), entry: meta.entry });
    totalLength += words.length;
    if (docs.length % 50 === 0) progress(docs.length, analysis.files.length);
  }
  const configs = new Map(), types = new Map();
  const parent = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const stem = (path) => path.split('/').at(-1).replace(/(?:\.d)?\.[^.]+$/, '').toLowerCase();
  for (const doc of docs) {
    if (doc.classification === 'Configuration') {
      const dir = parent(doc.path);
      configs.set(dir, [...(configs.get(dir) || []), doc.path]);
    }
    if (/\.d\.[cm]?ts$/i.test(doc.path)) {
      const key = stem(doc.path);
      types.set(key, [...(types.get(key) || []), doc.path]);
    }
  }
  for (const doc of docs) {
    let dir = parent(doc.path);
    while (true) {
      for (const path of configs.get(dir) || []) if (path !== doc.path) doc.related.push([path, 'Configuration in an ancestor directory']);
      if (!dir) break;
      dir = parent(dir);
    }
    for (const path of types.get(stem(doc.path)) || []) if (path !== doc.path) doc.related.push([path, 'Matching type definition name']);
  }
  return { docs, frequencies, averageLength: totalLength / Math.max(1, docs.length) };
}

const CATEGORY_TYPES = {
  Testing: ['Test'], Documentation: [], 'Feature implementation': ['Frontend', 'Backend', 'Service'],
  Refactoring: ['Utility', 'Service'], 'Performance optimization': ['Service', 'Utility'],
  'Architecture understanding': ['Configuration', 'Backend', 'Frontend'],
};

export function rankFiles(index, { task, category = 'Custom task', hints = [] }) {
  const terms = [...new Set(normalizeTask(task))];
  if (!terms.length) return [];
  const suggested = new Set(hints);
  const n = index.docs.length, avg = index.averageLength || 1;
  const ranked = [];
  for (const doc of index.docs) {
    const pathHits = terms.filter((t) => doc.pathWords.includes(t));
    const symbolHits = terms.filter((t) => doc.symbolWords.includes(t));
    const sourceHits = terms.filter((t) => doc.counts.has(t));
    let lexical = 0;
    for (const term of sourceHits) {
      const tf = doc.counts.get(term), df = index.frequencies.get(term) || 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      lexical += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * doc.length / avg));
    }
    const hinted = suggested.has(doc.path);
    if (!pathHits.length && !symbolHits.length && !sourceHits.length && !hinted) continue;
    const categoryMatch = (CATEGORY_TYPES[category] || []).includes(doc.classification)
      || category === 'Documentation' && doc.pathWords.includes('documentation') || category === 'Documentation' && /\.md$/i.test(doc.path);
    const structureMatch = category === 'Feature implementation' && doc.route ||
      category === 'Architecture understanding' && (doc.route || doc.model);
    const score = pathHits.length * 5 + symbolHits.length * 4 + lexical + (categoryMatch ? 1.5 : 0) +
      (structureMatch ? 1 : 0) + (hinted ? 8 : 0);
    const reasons = [];
    if (pathHits.length) reasons.push('Path matches ' + pathHits.join(', '));
    if (symbolHits.length) reasons.push('Symbols match ' + symbolHits.join(', '));
    if (sourceHits.length) reasons.push('Source contains ' + sourceHits.join(', '));
    if (categoryMatch) reasons.push('Matches the selected task category');
    if (structureMatch) reasons.push(doc.route ? 'Defines a detected route' : 'Defines a detected model');
    if (hinted) reasons.push('Suggested by another workspace');
    ranked.push({ path: doc.path, score, reasons, kind: 'direct', tokens: doc.tokens });
  }
  return ranked.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}

export function expandDependencies(index, ranked, { depth = 1, includeTests = true, includeConfig = true, limit = 100 } = {}) {
  const byPath = new Map(index.docs.map((d) => [d.path, d]));
  const selected = ranked.slice(0, limit);
  const seen = new Set(selected.map((r) => r.path));
  const queue = selected.map((r) => ({ path: r.path, level: 0 }));
  const result = [...selected];
  for (let i = 0; i < queue.length && result.length < limit; i++) {
    const current = queue[i], doc = byPath.get(current.path);
    if (!doc || current.level >= depth) continue;
    const links = [
      ...doc.outgoing.map((path) => [path, 'Imported by ' + doc.path]),
      ...doc.incoming.map((path) => [path, 'Imports ' + doc.path]),
      ...(includeTests ? doc.relatedTests.map((path) => [path, 'Related test for ' + doc.path]) : []),
      ...doc.related.filter(([path]) => includeConfig || byPath.get(path)?.classification !== 'Configuration'),
    ].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [path, reason] of links) {
      const next = byPath.get(path);
      if (!next || seen.has(path) || !includeTests && next.test || !includeConfig && next.classification === 'Configuration') continue;
      seen.add(path);
      result.push({ path, score: 0, reasons: [reason], kind: 'dependency', tokens: next.tokens });
      queue.push({ path, level: current.level + 1 });
      if (result.length >= limit) break;
    }
  }
  return result;
}

export function searchContext(index, options) {
  options = { includeTests: true, includeConfig: true, ...options };
  const docs = new Map(index.docs.map((d) => [d.path, d]));
  const hints = new Set(options.hints || []);
  const ranked = rankFiles(index, options).filter((r) => {
    const doc = docs.get(r.path);
    return (options.includeTests || !doc.test) && (options.includeConfig || doc.classification !== 'Configuration');
  }).sort((a, b) => Number(hints.has(b.path)) - Number(hints.has(a.path)) || b.score - a.score || a.path.localeCompare(b.path));
  return expandDependencies(index, ranked.slice(0, Math.max(30, Math.min(options.limit || 100, hints.size))), options);
}
