import { isBinaryExtension, MAX_FILE_BYTES, normalizeRelPath, shouldIgnorePath } from '../ignoreRules.js';
import { analyzeSource, readStaticConfig, readViteAliases } from './sourceAnalysis.js';
import { classifyFile, detectFrameworks, detectLanguage, isScriptLanguage } from './languages.js';
import { collectAliases, createResolver, directory } from './resolution.js';
import { architectureFindings, findCycles } from './findings.js';

const SOURCE = new Set(['JavaScript', 'JSX', 'TypeScript', 'TSX', 'Python', 'Java', 'C++', 'Go', 'Rust', 'Ruby', 'PHP', 'SQL', 'CSS', 'SCSS', 'HTML', 'Shell', 'Vue', 'Svelte', 'Prisma']);
const ENTRY = /(^|\/)(main|index|app|server|cli|entry|__main__)\.[cm]?[jt]sx?$|(^|\/)(page|route|layout)\.[jt]sx?$/i;

function fingerprint(records) {
  let hash = 2166136261;
  for (const file of records) {
    const value = `${file.path.length}:${file.path}:${file.content.length}:${file.content}`;
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function eligibleRecords(files, patterns = []) {
  const entries = Array.isArray(files) ? files : Object.values(files || {});
  const unique = new Map();
  for (const file of entries) {
    const path = normalizeRelPath(file.path);
    if (!path || path.split('/').includes('..') || shouldIgnorePath(path, patterns) || isBinaryExtension(path)
      || file.size > MAX_FILE_BYTES || typeof file.content !== 'string') continue;
    unique.set(path, { path, content: file.content, size: file.size, tokenCount: file.tokenCount });
  }
  return [...unique.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function analyzeRepository({ name, files, patterns = [] }, onProgress = () => {}) {
  const records = eligibleRecords(files, patterns);
  const aliases = collectAliases(records, readStaticConfig, readViteAliases);
  const resolve = createResolver(records.map((f) => f.path), aliases);
  const folders = new Set(), dependencies = [], manifests = [], routes = [], models = [], warnings = [];
  const filesOut = [], edges = [], unresolved = [], external = [];
  const languages = new Map();
  onProgress(0, records.length);
  for (let i = 0; i < records.length; i++) {
    const record = records[i], { path, content } = record;
    const language = detectLanguage(path), classification = classifyFile(path);
    const lines = content ? content.split(/\r?\n/) : [];
    const sourceLines = SOURCE.has(language) ? lines.filter((line) => line.trim()).length : 0;
    let dir = directory(path);
    while (dir) { folders.add(dir); dir = directory(dir); }
    const file = { id: path, path, language, classification, size: record.size ?? new TextEncoder().encode(content).length,
      lineCount: lines.length, sourceLines, tokenCount: record.tokenCount ?? Math.ceil(content.length / 4),
      entry: ENTRY.test(path), test: classification === 'Test', analysis: 'metadata', confidence: 'low',
      imports: [], exports: [], symbols: [], incoming: [], outgoing: [], relatedTests: [] };
    if (isScriptLanguage(language)) {
      const parsed = analyzeSource(content, path);
      file.analysis = parsed.warnings.includes('Source could not be parsed.') ? 'failed'
        : parsed.warnings.some((w) => w.includes('syntax errors')) ? 'partial' : 'parsed';
      file.confidence = parsed.warnings.length ? 'low' : 'high';
      file.exports = parsed.exports;
      file.symbols = parsed.symbols;
      for (const warning of parsed.warnings) warnings.push({ path, message: warning });
      for (const route of parsed.routes) routes.push({ ...route, file: path });
      for (const model of parsed.models) models.push({ ...model, file: path });
      if (/(^|\/)app\/.*\/route\.[jt]s$|(^|\/)app\/route\.[jt]s$/.test(path)) {
        const routePath = '/' + path.split('app/').at(-1).replace(/\/?route\.[jt]s$/, '').replace(/\[([^\]]+)\]/g, ':$1');
        for (const method of file.exports.filter((n) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(n))) routes.push({ method, path: routePath, file: path });
      }
      for (const imp of parsed.imports) {
        const resolution = resolve(path, imp.source);
        file.imports.push({ ...imp, importKind: imp.kind, ...resolution });
        if (resolution.kind === 'internal') edges.push({ from: path, to: resolution.target });
        else if (resolution.kind === 'unresolved') unresolved.push({ from: path, source: imp.source });
        else if (resolution.kind === 'external') external.push({ from: path, package: resolution.target });
      }
    }
    if (path.split('/').at(-1) === 'package.json') {
      const config = readStaticConfig(content);
      if (!config) warnings.push({ path, message: 'Package manifest could not be read.' });
      else {
        manifests.push({ path, name: typeof config.name === 'string' ? config.name : null });
        for (const group of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
          for (const [dep, version] of Object.entries(config[group] || {})) if (typeof version === 'string') dependencies.push({ name: dep, version, group, manifest: path });
        }
        for (const key of ['main', 'module', 'types', 'bin']) {
          const values = typeof config[key] === 'string' ? [config[key]] : Object.values(config[key] || {});
          for (const value of values) if (typeof value === 'string') file.manifestEntries = [...(file.manifestEntries || []), value];
        }
      }
    }
    if (language === 'Prisma') {
      for (const match of content.matchAll(/^\s*model\s+(\w+)\s*\{/gm)) models.push({ name: match[1], file: path });
    }
    const stat = languages.get(language) || { language, files: 0, sourceLines: 0 };
    stat.files++; stat.sourceLines += sourceLines; languages.set(language, stat);
    filesOut.push(file);
    if (i % 25 === 0 || i === records.length - 1) onProgress(i + 1, records.length);
  }
  const byPath = new Map(filesOut.map((f) => [f.path, f]));
  for (const manifest of filesOut.filter((f) => f.manifestEntries)) {
    for (const entry of manifest.manifestEntries) {
      const path = [directory(manifest.path), entry.replace(/^\.\//, '')].filter(Boolean).join('/');
      if (byPath.has(path)) byPath.get(path).entry = true;
    }
    delete manifest.manifestEntries;
  }
  const uniqueEdges = [...new Map(edges.map((e) => [`${e.from}\0${e.to}`, e])).values()];
  for (const { from, to } of uniqueEdges) {
    byPath.get(from)?.outgoing.push(to);
    byPath.get(to)?.incoming.push(from);
  }
  const stem = (p) => p.split('/').at(-1).replace(/\.(test|spec)\./, '.').replace(/\.[^.]+$/, '').toLowerCase();
  const testsByStem = new Map();
  for (const file of filesOut.filter((f) => f.test)) {
    const key = stem(file.path);
    testsByStem.set(key, [...(testsByStem.get(key) || []), file.path]);
  }
  for (const file of filesOut) {
    if (file.test) {
      const candidates = [...file.outgoing, ...file.incoming].filter((p) => !byPath.get(p)?.test);
      file.relatedTests = [...new Set(candidates)];
    } else file.relatedTests = file.incoming.filter((p) => byPath.get(p)?.test);
    if (!file.test && !file.relatedTests.length) {
      file.relatedTests = testsByStem.get(stem(file.path)) || [];
    }
  }
  const parsedCount = filesOut.filter((f) => f.analysis === 'parsed').length;
  const packageCount = new Set([...dependencies.map((d) => d.name), ...external.map((e) => e.package)]).size;
  const cycles = findCycles(filesOut.map((f) => f.path), uniqueEdges);
  return { name: name || 'local-repo', fingerprint: fingerprint(records), files: filesOut, folders: [...folders].sort(),
    languages: [...languages.values()].sort((a, b) => b.files - a.files || a.language.localeCompare(b.language)),
    frameworks: detectFrameworks(dependencies), manifests, dependencies, edges: uniqueEdges, external, routes, models,
    unresolved, warnings, cycles, findings: architectureFindings(filesOut, cycles, unresolved),
    metrics: { files: filesOut.length, folders: folders.size, sourceLines: filesOut.reduce((n, f) => n + f.sourceLines, 0),
      internal: uniqueEdges.length, packages: packageCount, routes: routes.length, tests: filesOut.filter((f) => f.test).length,
      entries: filesOut.filter((f) => f.entry).length, parsed: parsedCount,
      coverage: filesOut.length ? Math.round(parsedCount / filesOut.length * 100) : 0 } };
}
