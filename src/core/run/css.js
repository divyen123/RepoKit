// Prepares a project's stylesheets for the page that RepoKit runs.

export const isRemote = (href) => /^(?:https?:)?\/\//i.test(href);
const isFixed = (href) => !href || /^(?:data:|blob:|about:|#)/i.test(href);
export const ASSET = 'rk-asset:';

/** Cuts a stylesheet into its @import lines and the rest. Text in quotes, brackets and comments stays whole. */
export function splitImports(css) {
  const imports = [];
  let rest = '', last = 0;
  const scan = /\/\*[^]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|@import\b/g;
  for (let found; (found = scan.exec(css));) {
    if (found[0] !== '@import') continue;
    const end = /(?:url\(\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^)"']*)\s*\)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\([^)]*\)|[^;"'(])*;?/y;
    end.lastIndex = scan.lastIndex;
    const line = end.exec(css)[0], parts = line.match(/^\s*(?:url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)"']*?))\s*\)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*([^]*?);?$/);
    rest += css.slice(last, found.index);
    last = scan.lastIndex = end.lastIndex;
    if (parts) imports.push({ href: (parts[1] ?? parts[2] ?? parts[3] ?? parts[4] ?? parts[5] ?? '').trim(), how: parts[6].trim() });
  }
  return { imports, rest: rest + css.slice(last) };
}

/** `layer(base) supports(display: grid) print` around the text of an imported stylesheet. */
export function wrapImport(css, how) {
  const layer = how.match(/^layer(?:\(([^)]*)\))?\s*/), afterLayer = how.slice(layer?.[0].length || 0), supports = afterLayer.match(/^supports\((.*)\)\s*/), media = afterLayer.slice(supports?.[0].length || 0).trim();
  let text = layer ? `@layer ${layer[1] || ''}{${css}}` : css;
  if (supports) text = `@supports (${supports[1]}){${text}}`;
  return media ? `@media ${media}{${text}}` : text;
}

/** Gives every url() of a stylesheet a new address. `name(href)` returns it, or null to leave the old one. */
export const mapUrls = (css, name) => css.replace(/\/\*[^]*?\*\/|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*?))\s*\)/g, (whole, a, b, c) => { const href = a ?? b ?? c; if (href === undefined || isFixed(href)) return whole; const next = name(href); return next ? `url("${next}")` : whole; });

/**
 * One stylesheet with everything it imports. `find(href, from)` gives a file or null, `read(path)` its text, `load(url)` the text of a
 * stylesheet on the internet or null, `asset(href, from)` the new address of a picture or font.
 */
export async function joinCss({ css, from, find, read, load, asset, onMissing = () => {}, keep = () => false }, seen = new Set([from])) {
  const { imports, rest } = splitImports(css);
  const parts = await Promise.all(imports.map(async ({ href, how }) => {
    if (keep(href)) return `@import "${href}" ${how};`;
    if (isRemote(href) || isRemote(from)) {
      const url = new URL(href, isRemote(from) ? from : 'https://x/').href, text = seen.has(url) ? '' : await load(url);
      if (text === null) { onMissing(url); return ''; }
      return wrapImport(await joinCss({ css: text, from: url, find, read, load, asset, onMissing, keep }, new Set([...seen, url])), how);
    }
    const path = await find(href, from);
    if (!path) { onMissing(href); return ''; }
    if (seen.has(path)) return '';
    return wrapImport(await joinCss({ css: await read(path), from: path, find, read, load, asset, onMissing, keep }, new Set([...seen, path])), how);
  }));
  const own = mapUrls(rest, (href) => {
    if (isRemote(href) || isRemote(from)) { onMissing(href); return 'data:,'; }
    return asset(href, from);
  });
  // The browser takes @import only at the top, so lines that stay as they are go first.
  const isLine = (text) => /^@import [^{]*;$/.test(text);
  return [...parts.filter(isLine), ...parts.filter((text) => !isLine(text)), own].filter(Boolean).join('\n');
}

/**
 * Gives the classes of a CSS module names of their own: { css, names, others }. A class can take the look of another one with `composes`, and
 * then its name brings the other one along. `others` are those that come from another file: [class, name there, file].
 */
export function scopeCss(css, path) {
  let number = 0, classes = [];
  for (const letter of path) number = (number * 31 + letter.charCodeAt(0)) >>> 0;
  const end = number.toString(36).slice(0, 5), names = {}, others = [];
  const compose = (text) => {
    const [, list, from] = text.match(/^([^"']*?)(?:\sfrom\s+(global|"[^"]*"|'[^']*'))?\s*$/) || [];
    for (const name of (list || '').split(/[\s,]+/).filter(Boolean)) for (const own of classes) {
      if (from === 'global') names[own] += ` ${name}`;
      else if (from) others.push([own, name, from.slice(1, -1)]);
      else if (Object.hasOwn(names, name) && name !== own) { names[own] += ` ${names[name]}`; others.push(...others.filter(([owner]) => owner === name).map(([, ...rest]) => [own, ...rest])); }
    }
  };
  // Takes everything up to the next bracket or semicolon at once: a picture written into a stylesheet is one word of half a million letters.
  const text = css.replace(/((?:[^{};"'/]+|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\*[^]*?\*\/|["'/])+)(\{?)/g, (whole, head, isRule) => {
    if (!isRule) { const taken = head.match(/^(?:\s|\/\*[^]*?\*\/)*composes\s*:([^]*)$/)?.[1]; if (taken === undefined) return whole; compose(taken); return ''; }
    if (/^(?:\s|\/\*[^]*?\*\/)*@/.test(head)) return whole;
    classes = [];
    return `${head.replace(/\/\*[^]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|:global\(([^)]*)\)|:local\(([^)]*)\)|\.(-?[_a-zA-Z][\w-]*)/g, (part, all, own, name) => { if (all !== undefined) return all; const cls = name ?? own?.replace(/^\./, ''); if (!cls) return part; const scoped = `${cls}_${end}`; if (!Object.hasOwn(names, cls)) names[cls] = scoped; classes.push(cls); return `.${scoped}`; })}{`;
  });
  return { css: text, names, others };
}

/** What Tailwind could be asked for: every word of the code. It leaves out those it does not know. */
export function classWords(text, into = new Set()) {
  for (const [word] of text.matchAll(/[^\s"'`\\]+/g)) {
    if (word.length > 200) continue;
    into.add(word);
    const bare = word.replace(/^[({[<,]+/, '').replace(/[)}\],;:>]+$/, '');
    if (bare !== word && bare) into.add(bare);
  }
  return into;
}
export const isTailwindCss = (css) => /@import\s+(?:url\()?["']tailwindcss(?:\/[\w./-]+)?["']|@tailwind\s+(?:base|components|utilities|preflight)|@reference\b/.test(css);
