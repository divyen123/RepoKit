import { DEFAULT_IGNORE_PATTERNS, MAX_FILE_BYTES, isBinaryExtension, isSensitiveFilename, shouldIgnorePath } from '../ignoreRules.js';

// The files of a project, read one by one when a page needs them. Nothing is copied or kept anywhere else.

const NEVER = /^(?:node_modules|\.git|dist|build|out|\.next|\.svelte-kit|coverage|\.cache|\.turbo|\.vite)$/;
const split = (path) => { const cut = path.lastIndexOf('/'); return [cut < 0 ? '' : path.slice(0, cut), path.slice(cut + 1)]; };

const TYPES = { svg: 'image/svg+xml', css: 'text/css', html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm' };
/** A browser draws an SVG picture only when it is told that it is one, and files from an archive or an editor come without a type. */
export const typed = (path, blob) => { const type = !blob || blob.type ? '' : TYPES[path.split('.').pop().toLowerCase()]; return type ? blob.slice(0, blob.size, type) : blob; };

// Only an explicitly launched app needs its installed packages. A selected finished site
// has its own root. All other ignore rules still apply, including path-specific ones.
export function pageAccess({ patterns = DEFAULT_IGNORE_PATTERNS, runApp = false, builtRoot = '' } = {}) {
  const builtName = builtRoot.split('/').at(-1);
  const built = patterns.filter((one) => one !== builtName);
  const packages = patterns.filter((one) => !['node_modules', 'dist', 'build'].includes(one));
  return (path) => {
    if (!path || /[\\:\0]|(?:^|\/)\.{0,2}(?:\/|$)/.test(path)) return false;
    const installed = runApp && /(?:^|\/)node_modules(?:\/|$)/.test(path);
    const finished = builtRoot && (path === builtRoot || path.startsWith(builtRoot + '/'));
    if (installed) {
      // Packages often ship their own dist or build. Don't enable other ignored parent folders.
      const parent = path.split('node_modules')[0].replace(/\/$/, '');
      if (parent && shouldIgnorePath(parent, patterns)) return false;
    }
    return !shouldIgnorePath(path, installed ? packages : finished ? built : patterns);
  };
}

export async function pageText(path, blob, allowed) {
  if (!allowed(path) || isBinaryExtension(path)) throw new Error(path + ' is ignored or binary.');
  const file = await blob(path);
  if (!file) throw new Error(path + ' is missing.');
  if (file.size > MAX_FILE_BYTES) throw new RangeError(path + ' exceeds the 500 KB limit.');
  return file.text();
}

/** `list(folder)` gives [[name, isFolder]] or null, and `blob(path)` gives a file. Each folder is looked at once. */
export function createDisk({ list, blob }, options) {
  const access = pageAccess(options), allowed = (path) => access(path) && !isSensitiveFilename(path);
  const folders = new Map();
  const look = (folder) => {
    if (folder && !allowed(folder)) return null;
    if (!folders.has(folder)) folders.set(folder, Promise.resolve(list(folder)).then((rows) => rows && new Map(rows.filter(([name]) => allowed(folder ? folder + '/' + name : name))), () => null));
    return folders.get(folder);
  };
  const kind = async (path) => { if (!path) return true; const [folder, name] = split(path); return (await look(folder))?.get(name); };
  return {
    look,
    allowed,
    async blob(path) {
      if (!allowed(path)) return null;
      const file = await blob(path);
      return file && (isBinaryExtension(path) || file.size <= MAX_FILE_BYTES) ? file : null;
    },
    isFile: async (path) => (await kind(path)) === false,
    isFolder: async (path) => (await kind(path)) === true,
    text: (path) => pageText(path, blob, allowed),
    // A raw .env is never a module or an asset. Only explicitly public variables enter the app.
    async publicEnv(path) {
      if (!options?.runApp || !access(path) || !/(?:^|\/)\.env(?:\.local|\.development|\.production)?$/.test(path)) return {};
      const [folder, name] = split(path);
      if (!(await list(folder))?.some(([entry, dir]) => entry === name && !dir)) return {};
      const text = await pageText(path, blob, access);
      return Object.fromEntries([...text.matchAll(/^\s*(?:export\s+)?((?:VITE|REACT_APP|PUBLIC|NEXT_PUBLIC)_\w+)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\n#]*))/gm)].map(([, key, a, b, c]) => [key, a ?? b ?? (c || '').trim()]));
    },
    /** Every file below a folder, without packages and built files. */
    async under(folder, most = 4000) {
      const found = [], todo = [folder];
      while (todo.length && found.length < most) {
        const at = todo.shift();
        for (const [name, isFolder] of (await look(at)) || []) {
          const path = at ? `${at}/${name}` : name;
          if (!isFolder) found.push(path);
          else if (!NEVER.test(name)) todo.push(path);
        }
      }
      return found;
    },
  };
}

/** The same for files that are already there: { path: File or text }. */
export function diskOfFiles(files) {
  const folders = new Map([['', new Map()]]);
  for (const path of Object.keys(files)) {
    let folder = '';
    const parts = path.split('/');
    parts.forEach((name, i) => {
      const isFolder = i < parts.length - 1, full = folder ? `${folder}/${name}` : name;
      if (!folders.get(folder).has(name)) folders.get(folder).set(name, isFolder);
      if (isFolder && !folders.has(full)) folders.set(full, new Map());
      folder = full;
    });
  }
  return { list: (folder) => (folders.has(folder) ? [...folders.get(folder)] : null), blob: async (path) => { const file = files[path]; return typeof file === 'string' ? new Blob([file]) : file; } };
}
