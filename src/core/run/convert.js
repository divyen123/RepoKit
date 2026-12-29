import { transform } from 'sucrase/dist/index.js';
import { parse } from 'sucrase/dist/parser/index.js';
import { TokenType as T } from 'sucrase/dist/parser/tokenizer/types.js';
import { applyCuts } from '../page/files.js';
import { importNames } from './barrel.js';

// Turns one file of a project into code that a browser runs as it is: no JSX, no types, and require() instead of import.

const HTML = new Set('a abbr address article aside b blockquote button canvas caption cite code col colgroup dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i iframe img input ins kbd label legend li main mark menu meter nav ol optgroup option output p picture pre progress q s samp search section select small span strong sub summary sup svg table tbody td textarea tfoot th thead time tr u ul var video'.split(' '));
// Parts of a 3D scene take every property they get for one of the scene, so nothing may be added to them.
const NOT_HTML = /^(?:react|react-dom|three|@react-three\/.*|postprocessing|leva)(?:\/|$)/;
const isTs = (path) => /\.[cm]?tsx?$/i.test(path);

/** The names of parts that come from a package, such as Link or motion. They hand what they don't know on to the page. */
function packageParts(code, isOwnName) {
  const names = new Set();
  for (const [, what, , from] of code.matchAll(/^[ \t]*import\s+([^'"]+?)\s*from\s*(["'])([^"'\n]+)\2/gm)) if (!/^[./]/.test(from) && !NOT_HTML.test(from) && !isOwnName(from)) for (const [name] of importNames(what)) if (/^[A-Z]|^m(?:otion)?$/.test(name)) names.add(name);
  return names;
}

/** Writes the place in the code on every part that ends up on the page: `<h1 data-rk-src="src/App.jsx:12:5">`. */
export function markJsx(code, path, isOwnName = () => false) {
  if (!/<[A-Za-z]/.test(code)) return code;
  let tokens;
  try { ({ tokens } = parse(code, true, isTs(path), false)); } catch { return code; }
  const parts = packageParts(code, isOwnName), cuts = [], file = path.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  let line = 1, start = 0;
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i].type !== T.jsxTagStart || tokens[i + 1].type !== T.jsxName) continue;
    let last = i + 1;
    while (tokens[last + 1]?.type === T.dot && tokens[last + 2]?.type === T.jsxName) last += 2;
    const name = code.slice(tokens[i + 1].start, tokens[i + 1].end), end = tokens[last].end, tail = code.slice(tokens[last].start, end);
    if (!(last === i + 1 ? HTML.has(name) || parts.has(name) : parts.has(name) && (HTML.has(tail) || /^[A-Z]/.test(tail))) || code[end] === '<') continue;
    for (let next; (next = code.indexOf('\n', start)) >= 0 && next < tokens[i].start; start = next + 1) line += 1;
    cuts.push([end, end, ` data-rk-src="${file}:${line}:${tokens[i].start - start + 1}"`]);
  }
  return applyCuts(code, cuts);
}

const IS_MODULE = /(?:^|[;\n}*/])\s*(?:import\s*(?:[\w$*{"']|\.\s*meta)|export\s*(?:[{*]|default\b|const\b|let\b|var\b|function\b|class\b|async\b|enum\b|abstract\b|type\b|interface\b|namespace\b))/;

/** Other files can use an exported function before its own line has run, as in real modules. Files that need each other rely on it. */
function earlyExports(text) {
  const top = new Set([...text.matchAll(/^(?:async\s+)?function\s*\*?\s*([\w$]+)/gm)].map(([, name]) => name)), lines = [];
  for (const [, isDefault, name] of text.matchAll(/^[ \t]*export\s+(default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/gm)) lines.push(`exports.${isDefault ? 'default' : name} = ${name};`);
  if (top.size) for (const [, list] of text.matchAll(/\bexport\s*\{([^}]*)\}(?!\s*from\b)/g)) for (const part of list.split(',')) { const [name, as = name] = part.trim().split(/\s+as\s+/); if (top.has(name) && /^[\w$]+$/.test(as)) lines.push(`exports.${as} = ${name};`); }
  return lines.join('');
}

const REQUIRE = /\brequire\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g;
/** `how` is { isOwn, jsxImportSource, isOwnName }. Gives { code, needs, tried, isModule }: `needs` are the names it asks other files for, `tried` those that it can do without. */
export function convert(source, path, { isOwn = false, jsxImportSource, isOwnName } = {}) {
  const text = isOwn && /\.(?:[cm]?[jt]sx?|vue)$/i.test(path) ? markJsx(source, path, isOwnName) : source, isModule = IS_MODULE.test(text), transforms = [];
  if (/\.[jt]sx$/i.test(path) || (isOwn && !isTs(path) && /<[A-Za-z>]/.test(text))) transforms.push('jsx');
  if (isTs(path)) transforms.push('typescript');
  else if (isOwn && /@flow\b/.test(text.slice(0, 600))) transforms.push('flow');
  if (isModule || transforms.includes('jsx')) transforms.push('imports');
  let code = transforms.length ? transform(text, { transforms, disableESTransforms: true, preserveDynamicImport: true, production: true, jsxRuntime: 'automatic', ...(jsxImportSource ? { jsxImportSource } : {}), filePath: path }).code : text;
  if (isModule) {
    code = code.replace(/\bimport\s*\.\s*meta\b/g, '__rk_meta');
    // A file's own names win over those it passes on with `export * from`.
    code = code.replace('{enumerable: true, configurable: true, get: () => obj[key]}', '{enumerable: true, configurable: true, get: () => obj[key], set: (value) => { Object.defineProperty(exports, key, {enumerable: true, configurable: true, writable: true, value}); }}');
    const early = earlyExports(text);
    if (early) code = code.replace(/^(\s*"use strict";)?/, (start) => start + early);
  }
  code = code.replace(/(?<![.\w$])import\s*\(/g, '__rk_import(');
  const needs = new Set([...code.matchAll(REQUIRE)].map(([, , name]) => name).filter((name) => !/(?:^\.{1,2}\/.*|[/.-])development(?:[./-]|$)/.test(name)));
  const tried = new Set([...code.matchAll(/\btry\s*\{([^{}]*)\}/g)].flatMap(([, part]) => [...part.matchAll(REQUIRE)].map(([, , name]) => name)));
  return { code, needs: [...needs], tried, isModule };
}

export const syntaxError = (error, path) => { const at = error?.loc; return `${path}${at ? `:${at.line}` : ''} could not be read: ${String(error?.message || error).replace(/^Error transforming [^:]*: /, '').replace(/\s*\(\d+:\d+\)$/, '')}`; };
