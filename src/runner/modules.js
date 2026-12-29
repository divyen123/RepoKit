import { addFiles, addressOf, filled } from './files.js';
import { past, place, view } from './place.js';
import { HOME, ask, noteError } from './real.js';

// Runs the modules of the page: each one once, when somebody asks for it first.

const modules = new Map(), waiting = [], sheets = [];
let env = {}, tailwind = null, makeTailwind = null, words = [], entries = [];

/** Stands in for a package that is not there: whatever is taken from it does nothing and draws nothing. */
const nothing = new Proxy(function () { return null; }, { get: (own, key) => (key === '__esModule' ? true : typeof key === 'symbol' || key === 'then' || key === '$$typeof' || key === 'prototype' ? own[key] : key === 'displayName' || key === 'name' ? 'Missing' : nothing) });
const process = { env: {}, browser: true, version: '', versions: {}, platform: 'browser', argv: [], cwd: () => '/', on() {}, once() {}, off() {}, emitWarning() {}, nextTick: (work, ...rest) => queueMicrotask(() => work(...rest)) };

const whole = (all) => (all && all.__esModule ? all : { ...Object(all), default: all });
const take = (all, name) => (name === '*' ? whole(all) : name === 'default' ? (all && all.__esModule ? all.default : all) : all[name]);
/** Passes on what other modules hold, without running those that nobody asks for. */
function fill(one) {
  const { exports } = one.module, offer = (name, get) => { if (!(name in exports)) Object.defineProperty(exports, name, { enumerable: true, configurable: true, get }); };
  Object.defineProperty(exports, '__esModule', { value: true, configurable: true });
  for (const [name, [id, there]] of Object.entries(one.links)) offer(name, () => take(load(id), there));
  for (const id of one.all) { const all = load(id); for (const name of Object.keys(all)) if (name !== 'default') offer(name, () => all[name]); }
}

export function addModules(list) {
  for (const one of list) {
    if (one.react && !window.__rk.react) new Function(one.react)();
    const old = modules.get(one.id);
    if (old?.links && one.links) { old.links = one.links; old.all = one.all; if (old.module) fill(old); } else if (!old) modules.set(one.id, one);
  }
}

const GIVEN = ['require', 'module', 'exports', '__rk_meta', '__rk_import', 'window', 'self', 'globalThis', 'global', 'location', 'history', 'parent', 'top', 'process', '__dirname', '__filename'];
export function load(id) {
  const bundled = window.__rk.react;
  if (bundled && id.includes('node_modules/')) {
    const key = id.split('node_modules/').at(-1);
    if (Object.hasOwn(bundled, key)) return bundled[key];
  }
  const one = modules.get(id);
  if (!one || one.isEmpty) return nothing;
  if (one.module) return one.module.exports;
  const module = one.module = { exports: {}, id };
  if (one.links) { fill(one); return module.exports; }
  // The stylesheets that this one takes a look from come first, so that its own rules win.
  const dress = () => { if (one.css !== undefined) addStyle(id, one.css, one.isTailwind); };
  if (one.code === undefined) { dress(); return module.exports; }
  // Libraries look for others in a `try`. A stand-in would make them believe that it is there.
  const require = (name) => { const to = one.deps[name]; if (!to || to === 'rk:none') throw Object.assign(new Error(`Cannot find module '${name}'`), { code: 'MODULE_NOT_FOUND' }); return load(to); };
  const later = async (name) => {
    if (one.deps[name] === undefined || !modules.has(one.deps[name])) { const more = await ask({ type: 'need', name, from: one.base || id }); addFiles(more.assets); addModules(more.modules); one.deps[name] = more.id; await addWords(more.words); }
    const all = load(one.deps[name]);
    return all === nothing ? all : whole(all);
  };
  let run;
  try { run = new Function(...GIVEN, `return function () {${one.code}\n}\n//# sourceURL=${encodeURI(id)}`); } catch (error) { error.message = `${id}: ${error.message}`; throw error; }
  run(require, module, module.exports, { env, url: `${HOME}/${id}`, hot: undefined }, later, view, view, view, view, place, past, view, view, process, '/', `/${id}`).call(one.isModule ? undefined : module.exports);
  dress();
  return module.exports;
}

/** A part that opens later can use classes that no part before it did, so the stylesheets are made once more. */
async function addWords(more) {
  if (!tailwind || !more.length) return;
  words = [...words, ...more];
  tailwind = makeTailwind(words);
  await Promise.all(sheets.map(async ({ style, css }) => { const next = await styled(css, true); if (style.textContent !== next) style.textContent = next; }));
}

async function styled(css, isTailwind) {
  if (!isTailwind || !tailwind) return filled(css);
  try { return filled(await tailwind(css)); } catch (error) { noteError(`Tailwind: ${error.message}`); return filled(css); }
}
function addStyle(path, css, isTailwind) {
  const style = document.createElement('style');
  style.dataset.viteDevId = path.replace(/\?.*$/, '');
  if (isTailwind && tailwind) { sheets.push({ style, css }); waiting.push(styled(css, true).then((done) => { style.textContent = done; })); } else style.textContent = filled(css);
  document.head.append(style);
}
export const stylesReady = () => Promise.all(waiting);

/** Everything that is needed before the page is written. Gives its HTML with the finished styles. */
export async function prepare({ html, modules: list, env: values, entries: ids, tailwind: wind }) {
  env = values; process.env = values; entries = ids;
  addModules(list);
  if (wind) {
    words = wind.words;
    if (wind.version === 4) { new Function(wind.engine)(); const own = wind.module ? load(wind.module) : {}; makeTailwind = (list) => window.__rk_tailwind(list, own); } else makeTailwind = load(wind.module);
    tailwind = makeTailwind(words);
  }
  let text = html;
  for (const found of [...html.matchAll(/(<style [^>]*?) data-rk-tailwind([^>]*>)([^]*?)<\/style>/g)]) { const css = await styled(found[3].replaceAll('<\\/', '</'), true); text = text.replace(found[0], () => `${found[1]}${found[2]}${css.replace(/<\/style/gi, '<\\/style')}</style>`); }
  return filled(text);
}
window.__rk = { asset: (name) => addressOf(decodeURI(name.replace(/^rk-asset:/, ''))), start() { for (const id of entries) { try { load(id); } catch (error) { reportError(error); } } } };
