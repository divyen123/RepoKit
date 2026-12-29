import { exportsOf, importsOf, readBarrel } from './barrel.js';
import { looseJson } from './resolve.js';

// Follows the imports of a project from file to file and prepares every module the page needs. Loading like this, one file at a time,
// also lets a page ask for more later, such as a screen that opens after a click.

export const EMPTY = 'rk:empty';
/** Not there, and the file that asks for it has an answer to that. */
const NONE = 'rk:none';
const NODE_ONLY = /^(?:node:.*|assert|async_hooks|buffer|child_process|cluster|crypto|dns|events|fs|fs\/promises|http|http2|https|module|net|os|path|perf_hooks|process|querystring|readline|stream|string_decoder|timers|tls|tty|url|util|v8|vm|worker_threads|zlib)$/;
export const isUrl = (name) => /^(?:https?:)?\/\//i.test(name);
const bareOf = (name) => name.replace(/[?#].*$/, ''), queryOf = (name) => name.match(/\?.*$/)?.[0] || '';
const homeOf = (path) => path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];

/** What came up while one file was read: files it shows, files that are not there, packages, words for Tailwind, and what went wrong. */
export const createNotes = () => ({ assets: new Set(), missing: new Set(), packages: new Map(), unsupported: new Set(), problems: new Set(), words: new Set() });
export function addNotes(to, from) { for (const key of Object.keys(to)) for (const one of from[key]) { if (key === 'packages') to.packages.set(...one); else to[key].add(one); } return to; }

/**
 * `read(id, notes)` gives a module: { code, needs, isModule, css… }, see modules.js. `find(name, from)` gives a file, `false` for something
 * that stays empty in a browser, or null. `mapped(name, from)` is the page's own list of names, its import map. `lost(name, from, notes)`
 * hears about the rest.
 */
export function createGraph({ disk, find, read, mapped = () => null, lost }) {
  const modules = new Map(), jobs = new Set(), ready = new Map(), homes = new Map(), offers = new Map();
  /** A module that can be sent. Counts up each time a barrel offers more than before. */
  const finish = (one) => { ready.set(one.id, one); one.version = (one.version || 0) + 1; };
  const work = (job) => { const done = job().finally(() => jobs.delete(done)); jobs.add(done); return done; };

  /** False when running the files of a package changes nothing outside of them, as the package itself says. */
  async function hasEffects(path) {
    const home = homeOf(path);
    if (!home) return true;
    if (!homes.has(home)) homes.set(home, (async () => ((await disk.isFile(`${home}/package.json`)) ? looseJson(await disk.text(`${home}/package.json`))?.sideEffects : undefined))());
    const says = await homes.get(home);
    if (!Array.isArray(says)) return says !== false;
    return says.some((one) => new RegExp(`${one.replace(/^\.?\//, '').replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*')}$`).test(path));
  }

  /** The module behind a name, as its id. */
  async function resolve(name, from, notes = createNotes()) {
    const other = mapped(name, from);
    if (other) return other;
    if (/^data:/.test(name)) return EMPTY;
    if (isUrl(name)) return new URL(name, 'https://x/').href;
    if (isUrl(from)) { if (/^[./]/.test(name)) return new URL(name, from).href; lost(name, from, notes); return EMPTY; }
    if (name.startsWith('rk:')) return name;
    const bare = bareOf(name), file = await find(bare, bareOf(from));
    if (file) return file + queryOf(name);
    if (file === null && !NODE_ONLY.test(bare) && !/^virtual:/.test(bare)) lost(name, from, notes);
    return EMPTY;
  }

  /** The names a file offers, and through which of its lines. */
  async function offersOf(id) {
    if (!offers.has(id)) offers.set(id, disk.text(bareOf(id)).then(exportsOf, () => ({ names: new Set(), stars: [], isOpen: true })));
    return offers.get(id);
  }
  /** 'yes', 'maybe' or 'no'. */
  async function hasName(id, name, seen = new Set()) {
    if (id === EMPTY || seen.has(id)) return 'no';
    seen.add(id);
    const { names, stars, isOpen } = await offersOf(id);
    if (names.has(name)) return 'yes';
    let best = isOpen ? 'maybe' : 'no';
    for (const star of stars) { const found = await hasName(await resolve(star, id), name, seen); if (found === 'yes') return found; if (found === 'maybe') best = found; }
    return best;
  }

  /** Follows the lines of a barrel that somebody asks for. */
  async function open(one, wants) {
    const { names, stars } = one.barrel, asked = wants === 'all' ? [...names.keys()] : [...wants].filter((name) => !one.open.has(name));
    const isAll = wants === 'all' && !one.isWhole;
    if (isAll) one.isWhole = true;
    for (const name of asked) one.open.add(name);
    const loose = isAll ? stars : [];
    await Promise.all(asked.map(async (name) => {
      if (names.has(name)) {
        const [from, there] = names.get(name), id = await resolve(from, one.id, one.notes);
        one.links[name] = [id, there];
        add(id, there === '*' ? 'all' : new Set([there]));
        return;
      }
      if (name === 'default') return;
      for (const star of stars) {
        const id = await resolve(star, one.id, one.notes), found = await hasName(id, name);
        if (found === 'yes') { one.links[name] = [id, name]; add(id, new Set([name])); return; }
        if (found === 'maybe') loose.push(star);
      }
    }));
    for (const star of new Set(loose)) { const id = await resolve(star, one.id, one.notes); if (!one.all.includes(id)) one.all.push(id); add(id, 'all'); }
    finish(one);
  }

  /** Adds a module and everything it needs. `wants` are the names that somebody takes from it, or 'all'. */
  function add(id, wants = 'all') {
    if (!modules.has(id)) {
      modules.set(id, work(async () => {
        const notes = createNotes();
        let one;
        // One file that can't be read must not keep the rest of the page from opening.
        try { one = { id, notes, ...(await read(id, notes)) }; } catch (error) { notes.problems.add(`${bareOf(id)}: ${error?.message || error}`); one = { id, notes, isEmpty: true }; }
        if (one.text !== undefined && homeOf(id) && !(await hasEffects(id))) { const barrel = readBarrel(one.text); if (barrel) return { id, notes, barrel, open: new Set(), links: {}, all: [] }; }
        const taken = one.text === undefined ? null : importsOf(one.text), deps = {};
        delete one.text;
        await Promise.all((one.needs || []).map(async (name) => { const isTried = one.tried?.has(name), to = await resolve(name, one.base || id, isTried ? createNotes() : notes); if (isTried && to === EMPTY) deps[name] = NONE; else { deps[name] = to; add(to, taken?.get(name) ?? 'all'); } }));
        delete one.needs;
        delete one.tried;
        one.deps = deps;
        finish(one);
        return one;
      }));
    }
    work(async () => { const one = await modules.get(id); if (one.barrel) await open(one, wants); });
  }

  return {
    resolve,
    /**
     * Prepares modules with everything they need. Gives { modules, notes }: those that `sent` (id -> version) does not have yet, and what
     * came up in all of them.
     */
    async load(ids, sent = new Map()) {
      for (const id of ids) add(id);
      while (jobs.size) await Promise.all([...jobs]);
      const todo = [...ids], seen = new Set(), found = [], notes = createNotes();
      while (todo.length) {
        const id = todo.pop(), one = ready.get(id);
        if (!one || seen.has(id)) continue;
        seen.add(id);
        addNotes(notes, one.notes);
        todo.push(...(one.barrel ? [...Object.values(one.links).map(([to]) => to), ...one.all] : Object.values(one.deps || {})));
        if (sent.get(id) === one.version) continue;
        sent.set(id, one.version);
        if (one.bundledReact) found.push({ id, bundledReact: true });
        else found.push(one.barrel ? { id, links: { ...one.links }, all: [...one.all] } : { id, code: one.code, css: one.css, isTailwind: one.isTailwind, isModule: one.isModule, isEmpty: one.isEmpty, base: one.base, deps: one.deps });
      }
      return { modules: found, notes };
    },
  };
}
