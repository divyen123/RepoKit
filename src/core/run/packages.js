import { pageText } from './disk.js';

// Packages that a folder does not have, such as those of a template that was only just downloaded. They are read file by file from
// jsDelivr, a public copy of npm, as if they were in node_modules. RepoKit asks before it does this: the names go to that server.

const API = 'https://data.jsdelivr.com/v1/packages/npm', FILES = 'https://cdn.jsdelivr.net/npm';
/** The part of a version that a server can look up. `workspace:*`, `latest` and addresses become the newest one. */
const rangeOf = (text) => (/^[\^~<>=\d][\w.*+~^<>=| -]{0,100}$/.test(text || '') ? text : 'latest');
const packageName = /^(?:@[\w-][\w.-]*\/)?[\w-][\w.-]*$/;
/** The exact versions that a project was last installed with: { name: version }, from its package-lock.json. */
export const lockedVersions = (lock) => Object.fromEntries(Object.entries(lock?.packages || {}).flatMap(([path, { version }]) => { const name = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)$/)?.[1]; return name && version ? [[name, version]] : []; }));

/**
 * `disk` with more packages: { name: version } go into `root`/node_modules. Whatever those need comes along. `get(url)` gives a reply of
 * fetch(), and `onRead()` hears about each file.
 */
export function withPackages(disk, root, { get, onRead = () => {} }) {
  let locked = {};
  const wanted = new Map(), homes = new Map(), top = `${root ? `${root}/` : ''}node_modules/`;
  const replyOf = async (url) => { const reply = await get(url); if (!reply.ok) throw new Error(`${reply.status} ${url}`); return reply; };

  /** { version, folders, sizes } of a package, or null when there is no such package. */
  function homeOf(name) {
    if (!homes.has(name)) {
      homes.set(name, (async () => {
        const range = rangeOf(locked[name] || wanted.get(name)), version = /^\d+\.\d+\.\d+[\w.+-]*$/.test(range) ? range : (await (await replyOf(`${API}/${name}/resolved?specifier=${encodeURIComponent(range)}`)).json()).version;
        if (!/^[\w][\w.+-]*$/.test(version || '')) return null;
        const { files } = await (await replyOf(`${API}/${name}@${version}?structure=flat`)).json(), folders = new Map([['', new Map()]]);
        for (const { name: file } of files) {
          let folder = '';
          const parts = file.slice(1).split('/');
          parts.forEach((part, i) => { const isFolder = i < parts.length - 1; folders.get(folder).set(part, isFolder); if (isFolder) { folder = folder ? `${folder}/${part}` : part; if (!folders.has(folder)) folders.set(folder, new Map()); } });
        }
        // What this package needs is known from here on, in the version it asks for.
        const manifest = await (await replyOf(`${FILES}/${name}@${version}/package.json`)).json();
        for (const [other, range] of Object.entries({ ...manifest.peerDependencies, ...manifest.dependencies })) if (!wanted.has(other)) wanted.set(other, range);
        return { version, folders };
      })().catch(() => null));
    }
    return homes.get(name);
  }
  /** [name, the way inside of it] for a path of a package that is not in the folder itself. */
  async function outside(path) {
    if (!wanted.size || !path.startsWith(top) || !disk.allowed(path)) return null;
    const [, name, inside = ''] = path.slice(top.length).match(/^((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/) || [];
    return name && packageName.test(name) && wanted.has(name) && !(await disk.isFolder(top + name)) ? [name, inside] : null;
  }
  const look = async (folder) => { const found = await outside(folder); return found ? (await homeOf(found[0]))?.folders.get(found[1]) ?? null : disk.look(folder); };
  const kind = async (path) => { const found = await outside(path); if (!found) return undefined; const home = await homeOf(found[0]); if (!home) return null; if (!found[1]) return true; const cut = found[1].lastIndexOf('/'); return home.folders.get(cut < 0 ? '' : found[1].slice(0, cut))?.get(found[1].slice(cut + 1)) ?? null; };
  const files = new Map();
  return {
    ...disk,
    look,
    isFile: async (path) => { const is = await kind(path); return is === undefined ? disk.isFile(path) : is === false; },
    isFolder: async (path) => { const is = await kind(path); return is === undefined ? disk.isFolder(path) : is === true; },
    async blob(path) {
      const found = await outside(path);
      if (!found) return disk.blob(path);
      if (!(await this.isFile(path))) throw new Error('Unknown package file.');
      if (!files.has(path)) files.set(path, (async () => { const { version } = await homeOf(found[0]); onRead(); return (await replyOf(`${FILES}/${found[0]}@${version}/${found[1].split('/').map(encodeURIComponent).join('/')}`)).blob(); })());
      return files.get(path);
    },
    async text(path) { return (await outside(path)) ? pageText(path, (name) => this.blob(name), disk.allowed) : disk.text(path); },
    /** From now on these packages are there too: [{ name, version }]. `versions` are the exact ones, if they are known. */
    add(list, versions = {}) { locked = versions; for (const { name, version } of list) if (!wanted.has(name)) wanted.set(name, version); },
  };
}
