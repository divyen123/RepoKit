import { resolvePath } from '../page/files.js';

// Finds the file that a line such as `import x from 'y'` means, the way Vite and other build tools do.
// `disk` is { isFile(path), isFolder(path), text(path) }, all async, with paths from the top of the project.

const ENDINGS = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.mts', '.cjs', '.cts', '.json', '.vue', '.svelte'];
const FIELDS = ['browser', 'module', 'jsnext:main', 'main'];
const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const join = (...parts) => resolvePath('', parts.filter(Boolean).join('/'));

/** Text with comments and commas too many, as in tsconfig.json, or null. */
export function looseJson(text) {
  if (!text) return null;
  const plain = text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[^]*?\*\//g, (_, words) => words || '').replace(/,(\s*[}\]])/g, '$1');
  try { return JSON.parse(plain); } catch { return null; }
}

/** The file that `exports` of a package.json gives for a part of the package (`.` or `./part`). */
export function fromExports(exports, part, conditions) {
  const pick = (value, star) => {
    if (typeof value === 'string') return star === undefined ? value : value.replaceAll('*', star);
    if (Array.isArray(value)) { for (const item of value) { const found = pick(item, star); if (found) return found; } return null; }
    if (value && typeof value === 'object') { for (const [name, item] of Object.entries(value)) if (name === 'default' || conditions.includes(name)) { const found = pick(item, star); if (found !== undefined) return found; } return undefined; }
    return value === null ? null : undefined;
  };
  const isMap = exports && typeof exports === 'object' && !Array.isArray(exports) && Object.keys(exports).some((key) => key.startsWith('.'));
  if (!isMap) return part === '.' ? pick(exports) ?? null : null;
  if (part in exports) return pick(exports[part]) ?? null;
  const fits = Object.keys(exports).filter((key) => { const [before, after] = key.split('*'); return after !== undefined && part.startsWith(before) && part.endsWith(after) && part.length >= key.length - 1; }).sort((a, b) => b.indexOf('*') - a.indexOf('*'));
  for (const key of fits) { const [before, after] = key.split('*'); return pick(exports[key], part.slice(before.length, part.length - after.length)) ?? null; }
  return null;
}

const splitName = (name) => { const parts = name.split('/'), own = name.startsWith('@') ? parts.splice(0, 2) : parts.splice(0, 1); return { own: own.join('/'), part: parts.length ? `./${parts.join('/')}` : '.' }; };

/** `root` is the folder of the page. `aliases` are [[name, folder]], such as ['@', 'src']. */
export function createResolver({ disk, root = '', aliases = [], conditions = ['browser', 'module', 'production'] }) {
  const manifests = new Map(), known = new Map();
  const manifest = (folder) => { if (!manifests.has(folder)) manifests.set(folder, (async () => { const path = join(folder, 'package.json'); return (await disk.isFile(path)) ? looseJson(await disk.text(path)) : null; })()); return manifests.get(folder); };

  async function asFile(path) {
    if (await disk.isFile(path)) return path;
    for (const ending of ENDINGS) if (await disk.isFile(path + ending)) return path + ending;
    // TypeScript lets people write `./part.js` for a file called part.ts.
    const typed = path.match(/^(.*)\.([cm]?)jsx?$/);
    if (typed) for (const ending of [`.${typed[2]}ts`, '.tsx']) if (await disk.isFile(typed[1] + ending)) return typed[1] + ending;
    return null;
  }
  async function asFolder(path) {
    if (!(await disk.isFolder(path))) return null;
    const json = await manifest(path);
    for (const field of FIELDS) if (typeof json?.[field] === 'string') { const found = (await asFile(join(path, json[field]))) || (await asFile(join(path, json[field], 'index'))); if (found) return found; }
    return asFile(join(path, 'index'));
  }
  const asPath = async (path) => (await asFile(path)) || asFolder(path);

  /** Packages can swap their own files for the browser: { "./node.js": "./browser.js", "fs": false }. */
  async function swapped(name, from) {
    for (let folder = folderOf(from); ; folder = folderOf(folder)) {
      const json = await manifest(folder);
      if (json) {
        const map = typeof json.browser === 'object' ? json.browser : null;
        if (!map) return undefined;
        const inside = name.startsWith('.') ? `./${join(folderOf(from), name).slice(folder.length + 1)}` : name;
        const key = [inside, `${inside}.js`, `${inside}/index.js`].find((option) => option in map);
        return key === undefined ? undefined : map[key] === false ? false : typeof map[key] === 'string' && map[key].startsWith('.') ? join(folder, map[key]) : map[key];
      }
      if (!folder) return undefined;
    }
  }

  async function fromPackages(name, from, isRequire) {
    const { own, part } = splitName(name);
    for (let folder = folderOf(from); ; folder = folderOf(folder)) {
      const home = join(folder, 'node_modules', own);
      if (!folder.endsWith('node_modules') && await disk.isFolder(home)) {
        const json = await manifest(home);
        if (json?.exports !== undefined) {
          const found = fromExports(json.exports, part, [...conditions, isRequire ? 'require' : 'import']);
          if (found) { const path = await asFile(join(home, found)); if (path) return path; }
          if (part === '.' && !json.main && !json.module) return null;
        }
        const path = part === '.' ? await asFolder(home) : await asPath(join(home, part));
        if (path) return path;
      }
      if (!folder) return null;
    }
  }

  /** The path of a file, `false` for something that stays empty in a browser, or null when nothing was found. */
  async function find(name, from, isRequire) {
    if (from.includes('node_modules/')) { const other = await swapped(name, from); if (other === false) return false; if (other !== undefined) { if (await disk.isFile(other)) return other; if (other !== name) return find(other, from, isRequire); } }
    if (name.startsWith('.')) return asPath(join(folderOf(from), name));
    if (name.startsWith('/')) return (await asPath(join(root, name))) || (await asPath(join(root, 'public', name))) || asPath(join(name));
    if (name.startsWith('#')) {
      for (let folder = folderOf(from); ; folder = folderOf(folder)) { const json = await manifest(folder); if (json?.imports) { const found = fromExports(Object.fromEntries(Object.entries(json.imports).map(([key, value]) => [`./${key}`, value])), `./${name}`, [...conditions, 'import']); if (found) return found.startsWith('.') ? asFile(join(folder, found)) : find(found, from, isRequire); } if (json || !folder) break; }
    }
    if (!from.includes('node_modules/')) for (const [alias, folder] of aliases) if (name === alias || name.startsWith(alias.endsWith('/') ? alias : `${alias}/`)) { const found = await asPath(join(folder, name.slice(alias.length))); if (found) return found; }
    return fromPackages(name, from, isRequire);
  }

  return (name, from, isRequire = false) => {
    const key = `${isRequire ? 'r' : 'i'} ${folderOf(from)} ${name}`;
    if (!known.has(key)) known.set(key, find(name, from, isRequire));
    return known.get(key);
  };
}

/** Short names for folders: from tsconfig.json or jsconfig.json, and from the usual lines in vite.config. */
export async function readAliases(disk, root = '') {
  const aliases = new Map(), read = async (path) => ((await disk.isFile(path)) ? disk.text(path) : '');
  async function config(path, deep = 0) {
    const json = looseJson(await read(path));
    if (!json || deep > 4) return;
    const folder = folderOf(path), { baseUrl, paths } = json.compilerOptions || {}, base = join(folder, baseUrl || '');
    for (const [name, [to] = []] of Object.entries(paths || {})) if (to) aliases.set(name.replace(/\/?\*$/, ''), join(base, to.replace(/\/?\*$/, '')));
    for (const { path: next } of json.references || []) await config(/\.json$/.test(next) ? join(folder, next) : join(folder, next, 'tsconfig.json'), deep + 1);
    if (typeof json.extends === 'string' && json.extends.startsWith('.')) await config(join(folder, json.extends.endsWith('.json') ? json.extends : `${json.extends}.json`), deep + 1);
  }
  for (const name of ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json']) await config(join(root, name));
  for (const ending of ['js', 'ts', 'mjs', 'mts']) {
    const text = await read(join(root, `vite.config.${ending}`)), alias = text.match(/alias\s*:\s*(?:\{([^]*?)\}\s*,?|\[([^]*?)\]\s*,?)\s*[\n}]/);
    for (const [, name, to] of (alias?.[1] || alias?.[2] || '').matchAll(/(?:find\s*:\s*)?["']?(?<![\w@/.-])([@~#\w][\w@/.-]*)["']?\s*(?::|,\s*replacement\s*:)\s*[^\n]*?["']([./][^"']*)["']/g)) if (!aliases.has(name)) aliases.set(name.replace(/\/$/, ''), join(root, to));
  }
  if (!aliases.has('@') && await disk.isFolder(join(root, 'src'))) aliases.set('@', join(root, 'src'));
  return [...aliases].sort((a, b) => b[0].length - a[0].length);
}
