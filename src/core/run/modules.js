import { convert, syntaxError } from './convert.js';
import { classWords, scopeCss } from './css.js';
import { EMPTY, addNotes, isUrl } from './graph.js';

// What each kind of file becomes when a page imports it.

const CODE = /\.(?:[cm]?[jt]sx?)$/i, STYLE = /\.css$/i, TEXT = /\.(?:glsl|vert|frag|vs|fs|wgsl|txt|md|mdx|csv|html?)$/i;
export const NOT_YET = /\.(?:scss|sass|less|styl|vue|svelte|astro)$/i;
const json = JSON.stringify, folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Turns SVG text into something React can draw. */
const svgPart = (svg, address) => `const { createElement } = require('react');
const box = new DOMParser().parseFromString(${json(svg)}, 'image/svg+xml').documentElement, own = Object.fromEntries([...box.attributes].map(({ name, value }) => [name === 'class' ? 'className' : name.replace(/[-:]([a-z])/g, (_, letter) => letter.toUpperCase()), value]));
const Part = ({ title, titleId, ...props }) => createElement('svg', { ...own, ...props, dangerouslySetInnerHTML: { __html: box.innerHTML } });
module.exports = { __esModule: true, ReactComponent: Part, default: ${address ? `__rk.asset(${json(address)})` : 'Part'} };`;

function relative(from, to) {
  const a = from ? from.split('/') : [], b = to.split('/');
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  return `${a.length > same ? '../'.repeat(a.length - same) : './'}${b.slice(same).join('/')}`;
}

/** Vite's shortcuts that need the list of files: import.meta.glob() and new URL('./x', import.meta.url). */
async function expand(code, path, { disk, find, asset, root }) {
  const jobs = [];
  for (const found of code.matchAll(/new\s+URL\(\s*(["'`])([^"'`$]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g)) jobs.push((async () => { const file = await find(found[2], path); return [found.index, found[0].length, file && !CODE.test(file) ? `new URL(__rk.asset(${json(asset(file))}))` : found[0]]; })());
  for (const found of code.matchAll(/import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|["'`][^"'`]+["'`])\s*(?:,\s*(\{[^}]*\}))?\s*,?\s*\)/g)) {
    jobs.push((async () => {
      const patterns = [...found[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map(([, name]) => name), how = found[2] || '', part = how.match(/import\s*:\s*["'`]([^"'`]+)/)?.[1];
      const query = how.match(/query\s*:\s*["'`]([^"'`]+)/)?.[1] || (/as\s*:\s*["'`]raw/.test(how) ? '?raw' : /as\s*:\s*["'`]url/.test(how) ? '?url' : '');
      const full = (name) => decodeURI(name.startsWith('/') ? `${root ? `${root}/` : ''}${name.slice(1)}` : new URL(name, `x://y/${path}`).pathname.slice(1));
      const rule = (name) => new RegExp(`^${full(name).replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, list) => `(?:${list.split(',').join('|')})`).replace(/\*\*\/?/g, '\u0001').replace(/\*/g, '[^/]*').replaceAll('\u0001', '(?:.*/)?')}$`);
      const files = new Set(), not = patterns.filter((name) => name.startsWith('!')).map((name) => rule(name.slice(1)));
      for (const pattern of patterns.filter((name) => !name.startsWith('!'))) { const fits = rule(pattern); for (const file of await disk.under(folderOf(`${full(pattern).split(/[*{]/)[0]}x`))) if (file !== path && fits.test(file) && !not.some((no) => no.test(file))) files.add(file); }
      const rows = [...files].sort().map((file) => [patterns[0].startsWith('/') ? `/${root ? file.slice(root.length + 1) : file}` : relative(folderOf(path), file), `${relative(folderOf(path), file)}${query}`]);
      return [found.index, found[0].length, `({${rows.map(([key, name]) => `${json(key)}: ${/eager\s*:\s*true/.test(how) ? `require(${json(name)})${part ? `[${json(part)}]` : ''}` : `() => import(${json(name)})${part ? `.then((all) => all[${json(part)}])` : ''}`}`).join(',')}})`];
    })());
  }
  const cuts = (await Promise.all(jobs)).sort((a, b) => b[0] - a[0]);
  return cuts.reduce((now, [at, length, put]) => now.slice(0, at) + put + now.slice(at + length), code);
}

/**
 * Gives `read(id, notes)` for the graph. `extra` holds pieces of code that are no files: Map(id -> { code, from }). `styleOf(path)` gives a
 * finished stylesheet, and `assetFor(notes)` a function that notes a picture or font that the page needs.
 */
export function createReader({ disk, find, extra, styleOf, assetFor, load, root, isReactScripts, jsxImportSource, isOwnName }) {
  async function code(text, path, isOwn, notes) {
    const asset = assetFor(notes);
    if (isOwn) { classWords(text, notes.words); if (/import\.meta/.test(text)) text = await expand(text, path, { disk, find, asset, root }); }
    try { return { ...convert(text, path, { isOwn, jsxImportSource, isOwnName }), text }; } catch (error) { notes.problems.add(syntaxError(error, path)); return { code: `throw new SyntaxError(${json(syntaxError(error, path))});` }; }
  }
  return async function read(id, notes) {
    if (id === EMPTY) return { isEmpty: true };
    const asset = assetFor(notes);
    if (extra.has(id)) { const { code: text, from } = extra.get(id); return { ...(await code(text, id, id.startsWith('rk:page'), notes)), base: from }; }
    if (isUrl(id)) { const text = await load(id); if (text === null) { notes.missing.add(id); return { isEmpty: true }; } return code(text, new URL(id).pathname, false, notes); }
    const [path, query] = [id.replace(/\?.*$/, ''), id.match(/\?.*$/)?.[0] || ''], isOwn = !path.includes('node_modules/');
    if (/[?&]raw\b/.test(query)) return { code: `module.exports = { __esModule: true, default: ${json(await disk.text(path))} };` };
    if (/\.svg$/i.test(path) && (/[?&](?:react|component)\b/.test(query) || (isReactScripts && isOwn))) return { code: svgPart(await disk.text(path), isReactScripts && asset(path)), needs: ['react'] };
    if (STYLE.test(path) && !/[?&]url\b/.test(query)) {
      const { css, isTailwind, notes: found } = await styleOf(path);
      addNotes(notes, found);
      if (/[?&]inline\b/.test(query)) return { code: `module.exports = { __esModule: true, default: ${json(css)} };` };
      if (!/\.module\.css$/i.test(path)) return { css, isTailwind };
      const { css: own, names, others } = scopeCss(css, path), taken = others.map(([name, there, from]) => `module.exports[${json(name)}] += ' ' + (require(${json(from)})[${json(there)}] || '');`);
      return { css: own, isTailwind, needs: [...new Set(others.map(([, , from]) => from))], code: `module.exports = ${json(names)}; ${taken.join(' ')} module.exports.default = module.exports;` };
    }
    if (NOT_YET.test(path)) { notes.unsupported.add(path); return { isEmpty: true }; }
    if (/\.json$/i.test(path) && !query) { const text = await disk.text(path); if (isOwn) classWords(text, notes.words); return { code: `module.exports = ${text.trim() || 'null'};` }; }
    if (CODE.test(path) && !query) {
      let text;
      try { text = await disk.text(path); } catch (error) {
        const suffix = 'node_modules/react-dom/cjs/react-dom-client.production.js';
        if (!(error instanceof RangeError) || !path.endsWith(suffix)) throw error;
        const manifest = JSON.parse(await disk.text(folderOf(folderOf(path)) + '/package.json'));
        if (manifest.name !== 'react-dom' || !/^19\./.test(manifest.version)) throw error;
        return { bundledReact: true };
      }
      return code(text, path, isOwn, notes);
    }
    if (TEXT.test(path) && !query) return { code: `module.exports = { __esModule: true, default: ${json(await disk.text(path))} };` };
    return { code: `module.exports = { __esModule: true, default: __rk.asset(${json(asset(path))}) };` };
  };
}
