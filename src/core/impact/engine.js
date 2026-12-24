export const SCENARIOS = [
  { id: 'internal', label: 'Internal implementation change', guidance: 'Review behavior and related tests. Existing imports may remain valid.' },
  { id: 'signature', label: 'Function signature change', guidance: 'Review callers for argument and return value compatibility.' },
  { id: 'export', label: 'Export removal', guidance: 'Review imports and re-exports of the public name.' },
  { id: 'delete', label: 'File deletion', guidance: 'Review all references to the file and replace or remove them.' },
  { id: 'rename', label: 'File rename', guidance: 'Review import paths, entry points, and documented references.' },
  { id: 'config', label: 'Configuration change', guidance: 'Review consumers of the configuration. Tooling effects may extend beyond imports.' },
  { id: 'contract', label: 'API contract change', guidance: 'Review public consumers and compatibility tests. Runtime clients may be outside the repository.' },
];

const cache = new WeakMap();

// The DNA file records already contain both directions of each resolved edge.
export function getImpactIndex(analysis) {
  if (cache.has(analysis)) return cache.get(analysis);
  const byPath = new Map(analysis.files.map((file) => [file.path, file]));
  const unresolved = new Map();
  for (const item of analysis.unresolved || []) {
    if (!unresolved.has(item.from)) unresolved.set(item.from, []);
    unresolved.get(item.from).push(item.source);
  }
  const index = { byPath, unresolved, files: analysis.files };
  cache.set(analysis, index);
  return index;
}

export function classifyImpact({ distance, relationship, scenario, critical, uncertain }) {
  if (critical) return { priority: 'Critical', reason: 'Explicitly marked for critical review.' };
  if (relationship === 'test') return { priority: 'Low', reason: 'Related test for verification.' };
  if (relationship === 'support') return { priority: 'Low', reason: 'Supporting dependency of a target.' };
  if (uncertain) return { priority: 'Low', reason: 'Relationship has limited static evidence.' };
  if (distance === 0) return { priority: 'High', reason: 'Selected modification target.' };
  if (distance === 1 && scenario !== 'internal') return { priority: 'High', reason: 'Direct dependent of a potentially breaking change.' };
  if (distance === 1) return { priority: 'Medium', reason: 'Direct dependent may observe changed behavior.' };
  return { priority: 'Medium', reason: 'Indirect dependent may be affected through an import chain.' };
}

function symbolLink(file, target, symbol) {
  const imports = file.imports.filter((item) => item.kind === 'internal' && item.target === target);
  if (!imports.length) return { include: true, uncertain: true, detail: 'Resolved file dependency' };
  const matches = imports.some((item) => item.symbols?.includes(symbol));
  const broad = imports.some((item) => !item.symbols?.length || item.symbols.includes('*') ||
    ['dynamic', 'require'].includes(item.importKind));
  return { include: matches || broad, uncertain: !matches, detail: matches
    ? 'Imports or re-exports ' + symbol : 'Import does not identify a specific symbol' };
}

function importedNames(file, target) {
  return [...new Set((file.imports || []).filter((item) => item.kind === 'internal' && item.target === target)
    .flatMap((item) => item.symbols || []).filter((name) => name !== '*'))];
}

export function reconstructPath(path, parents) {
  const result = [], seen = new Set();
  while (path && !seen.has(path)) {
    seen.add(path); result.push(path); path = parents.get(path);
  }
  return result.reverse();
}

export function analyzeImpact(analysis, options = {}, progress = () => {}) {
  const index = getImpactIndex(analysis);
  const targets = [...new Set(options.targets || [])].filter((p) => index.byPath.has(p));
  const depth = Math.max(1, Math.min(6, Number(options.depth) || 3));
  const limit = Math.max(targets.length, Math.min(1000, Math.max(25, Number(options.limit) || 300)));
  const scenario = SCENARIOS.some((s) => s.id === options.scenario) ? options.scenario : 'internal';
  const critical = new Set(options.critical || []);
  const symbol = targets.length === 1 && index.byPath.get(targets[0]).exports?.includes(options.symbol)
    ? options.symbol : '';
  const parents = new Map(), distances = new Map(), evidence = new Map(), uncertain = new Map(), linked = new Map();
  const queue = [...targets], findings = new Map();
  for (const path of targets) { distances.set(path, 0); parents.set(path, null); }
  let truncated = false, scanned = 0;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const path = queue[cursor], distance = distances.get(path), file = index.byPath.get(path);
    if (!file) continue;
    const relationship = distance === 0 ? 'target' : file.test ? 'test' : 'dependent';
    findings.set(path, makeFinding(file, relationship, distance, reconstructPath(path, parents),
      evidence.get(path) || 'Selected target', Boolean(uncertain.get(path)), scenario, critical,
      linked.get(path) || (symbol ? [symbol] : file.exports || [])));
    if (++scanned % 50 === 0) progress(scanned, queue.length);
    if (distance >= depth) continue;
    for (const next of [...file.incoming].sort()) {
      if (distances.has(next) || !index.byPath.has(next)) continue;
      if (options.includeTests === false && index.byPath.get(next).test) continue;
      const link = symbol && distance === 0 ? symbolLink(index.byPath.get(next), path, symbol)
        : { include: true, uncertain: Boolean(symbol), detail: 'Imports ' + path +
          (symbol ? '; further symbol propagation is unverified' : '') };
      if (!link.include) continue;
      if (queue.length >= limit) { truncated = true; continue; }
      distances.set(next, distance + 1); parents.set(next, path);
      uncertain.set(next, Boolean(uncertain.get(path)) || link.uncertain);
      evidence.set(next, link.detail); queue.push(next);
      linked.set(next, symbol && distance === 0 ? link.uncertain ? [] : [symbol] : importedNames(index.byPath.get(next), path));
    }
  }
  if (options.includeTests !== false) {
    for (const path of queue) {
      const file = index.byPath.get(path);
      if (file.test) continue;
      for (const test of file.relatedTests || []) {
        const meta = index.byPath.get(test);
        if (!meta?.test || findings.has(test)) continue;
        if (findings.size >= limit) { truncated = true; continue; }
        findings.set(test, makeFinding(meta, 'test', distances.get(path) + 1,
          [...reconstructPath(path, parents), test], 'Related test for ' + path, true, scenario, critical));
      }
    }
  }
  const unresolved = [...findings.keys()].flatMap((path) => (index.unresolved.get(path) || [])
    .map((source) => ({ path, source })));
  const items = [...findings.values()];
  const parsed = analysis.files.filter((f) => f.analysis === 'parsed').length;
  return { targets, symbol, scenario, depth, limit, truncated, findings: items, unresolved,
    coverage: analysis.files.length ? Math.round(100 * parsed / analysis.files.length) : 0,
    metrics: { targets: targets.length, direct: items.filter((f) => f.relationship === 'dependent' && f.distance === 1).length,
      indirect: items.filter((f) => f.relationship === 'dependent' && f.distance > 1).length,
      tests: items.filter((f) => f.test && f.relationship !== 'target').length },
  };
}

function makeFinding(file, relationship, distance, path, evidence, uncertain, scenario, critical, relatedSymbols = []) {
  return { path: file.path, relationship, distance, impactPath: path, evidence, test: file.test,
    symbols: (file.symbols || []).map((s) => s.name), relatedSymbols,
    confidence: uncertain ? 'low' : file.analysis === 'parsed' ? 'high' : 'medium',
    ...classifyImpact({ distance, relationship, scenario, critical: critical.has(file.path), uncertain }) };
}

// Follow the existing outgoing links for supporting files without rebuilding edges.
export function supportingFiles(analysis, paths, limit = 100, depth = 1) {
  const { byPath } = getImpactIndex(analysis);
  const selected = new Set(paths.filter((p) => byPath.has(p)));
  let frontier = [...selected];
  for (let level = 0; level < Math.min(depth, 6); level++) {
    const nextLevel = [];
    for (const path of frontier) {
      for (const next of byPath.get(path).outgoing) {
        if (selected.size >= limit) return [...selected];
        if (byPath.has(next) && !selected.has(next)) { selected.add(next); nextLevel.push(next); }
      }
    }
    frontier = nextLevel;
  }
  return [...selected];
}
