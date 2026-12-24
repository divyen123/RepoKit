import { normalizeRelPath } from '../ignoreRules.js';

const EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.json', '.css', '.vue', '.svelte'];
const BUILTINS = new Set(['assert', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto', 'dgram', 'dns', 'events', 'fs', 'http', 'http2', 'https', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'querystring', 'readline', 'stream', 'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm', 'worker_threads', 'zlib', 'test']);

export function joinPath(base, target) {
  const parts = [];
  for (const part of `${base}/${target}`.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

export function directory(path) {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

export function packageName(source) {
  const parts = source.split('/');
  return source.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

export function createResolver(paths, aliases = []) {
  const available = new Set(paths.map(normalizeRelPath));
  const ordered = [...aliases].sort((a, b) => b.pattern.length - a.pattern.length || b.base.length - a.base.length);
  function find(path) {
    if (path === null) return null;
    const candidates = [path, ...EXTENSIONS.map((ext) => path + ext), ...EXTENSIONS.map((ext) => `${path}/index${ext}`)];
    // TypeScript commonly imports emitted .js names from .ts source files.
    if (/\.[cm]?jsx?$/.test(path)) candidates.push(path.replace(/\.[cm]?jsx?$/, '.ts'), path.replace(/\.[cm]?jsx?$/, '.tsx'));
    return candidates.find((candidate) => available.has(candidate)) || null;
  }
  return function resolveImport(from, source) {
    if (source.startsWith('.')) {
      const target = find(joinPath(directory(from), source));
      return target ? { kind: 'internal', target } : { kind: 'unresolved', target: source };
    }
    if (source.startsWith('node:') || BUILTINS.has(source.split('/')[0])) return { kind: 'builtin', target: source };
    for (const { pattern, targets, base, scope = base } of ordered) {
      if (scope && !from.startsWith(`${scope}/`)) continue;
      const star = pattern.indexOf('*');
      let capture = '';
      if (star >= 0) {
        const prefix = pattern.slice(0, star), suffix = pattern.slice(star + 1);
        if (!source.startsWith(prefix) || !source.endsWith(suffix) || source.length < prefix.length + suffix.length) continue;
        capture = source.slice(prefix.length, source.length - suffix.length || undefined);
      } else if (source !== pattern && !source.startsWith(`${pattern}/`)) continue;
      else if (source !== pattern) capture = source.slice(pattern.length + 1);
      for (const target of targets) {
        const expanded = target.replace('*', capture);
        const found = find(joinPath(base, star < 0 && capture ? `${expanded}/${capture}` : expanded));
        if (found) return { kind: 'internal', target: found };
      }
      return { kind: 'unresolved', target: source };
    }
    if (/^(\/|#|@\/|~\/)/.test(source) || source.includes('://')) return { kind: 'unresolved', target: source };
    return { kind: 'external', target: packageName(source) };
  };
}

export function collectAliases(records, readConfig, readVite) {
  const aliases = [];
  for (const file of records) {
    const name = file.path.split('/').at(-1);
    const base = directory(file.path);
    if (['tsconfig.json', 'jsconfig.json'].includes(name)) {
      const config = readConfig(file.content);
      const options = config?.compilerOptions;
      const root = joinPath(base, typeof options?.baseUrl === 'string' ? options.baseUrl : '.');
      if (root === null) continue;
      for (const [pattern, targets] of Object.entries(options?.paths || {})) {
        if (Array.isArray(targets)) aliases.push({ pattern, targets: targets.filter((t) => typeof t === 'string'), base: root, scope: base });
      }
    } else if (/^vite\.config\.[cm]?[jt]s$/.test(name)) {
      for (const [pattern, target] of Object.entries(readVite(file.content))) {
        aliases.push({ pattern, targets: [target], base });
      }
    }
  }
  return aliases;
}
