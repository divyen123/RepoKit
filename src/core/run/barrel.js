// Many packages have one file that only passes on what others hold: `export { default as Star } from './icons/star.js'`, for
// thousands of icons. Reading all of them for the three that a page uses would take most of the time. So such a "barrel" is
// read like a list, and only the lines that somebody asks for are followed.

const GAP = /(?:\s|;|\/\/[^\n]*(?:\n|$)|\/\*[^]*?\*\/|"use \w+"|'use \w+')+/y;
const LINE = /import\s*(?:([^'"]*?)\s*from\s*)?(["'])([^"'\n]+)\2|export\s*\*\s*(?:as\s+([\w$]+)\s*)?from\s*(["'])([^"'\n]+)\5|export\s*\{([^}]*)\}\s*(?:from\s*(["'])([^"'\n]+)\8)?/y;
const pairs = (list) => list.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '').split(',').map((part) => part.trim()).filter((part) => part && !/^type\s+[\w$]/.test(part)).map((part) => { const [from, to = from] = part.split(/\s+as\s+/); return [from.trim(), to.trim()]; });

/** What a file passes on: { names: Map(name -> [file, name there]), stars: [file] }, or null when it does anything else. */
export function readBarrel(text) {
  const locals = new Map(), names = new Map(), stars = [], own = [];
  for (let at = 0; at < text.length;) {
    GAP.lastIndex = LINE.lastIndex = at;
    if (GAP.test(text)) { at = GAP.lastIndex; continue; }
    LINE.lastIndex = at;
    const [line, what, , from, alias, , star, list, , source] = LINE.exec(text) || [];
    if (line === undefined) return null;
    at = LINE.lastIndex;
    if (from !== undefined) for (const [local, name] of importNames(what || '')) locals.set(local, [from, name]);
    else if (alias) names.set(alias, [star, '*']);
    else if (star) stars.push(star);
    else if (source) for (const [name, as] of pairs(list)) names.set(as, [source, name]);
    else own.push(...pairs(list));
  }
  for (const [local, as] of own) { if (!locals.has(local)) return null; names.set(as, locals.get(local)); }
  return names.size + stars.length ? { names, stars } : null;
}

/** `React, { useState as use }` as [[local name, name in the file]]. */
export function importNames(what) {
  const names = [], text = what.trim().replace(/^type\s+(?!from\b|,)/, ''), all = text.match(/\*\s*as\s+([\w$]+)/), first = text.match(/^[\w$]+/), list = text.match(/\{([^}]*)\}/);
  if (first) names.push([first[0], 'default']);
  if (all) names.push([all[1], '*']);
  if (list) for (const [name, as] of pairs(list[1])) names.push([as, name]);
  return names;
}

/** Which names a file takes from others: Map(file -> Set of names, or 'all'). Found by reading, so text that looks the same counts too. */
export function importsOf(text) {
  const wants = new Map();
  const want = (from, name) => { if (name === '*' || wants.get(from) === 'all') wants.set(from, 'all'); else wants.set(from, (wants.get(from) || new Set()).add(name)); };
  for (const [, isType, what, , from] of text.matchAll(/\bimport\s+(type\s+(?!from\b))?([\w$*{][^'"()=;]*?)\s*from\s*(["'])([^"'\n]+)\3/g)) if (!isType) for (const [, name] of importNames(what)) want(from, name);
  for (const [, list, , from] of text.matchAll(/\bexport\s*(?:\{([^}]*)\}|\*[^'"]*?)\s*from\s*(["'])([^"'\n]+)\2/g)) { if (list === undefined) want(from, '*'); else for (const [name] of pairs(list)) want(from, name); }
  for (const [, , from] of text.matchAll(/\brequire\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g)) want(from, '*');
  return wants;
}

/** The names that a file offers, by reading its text. `isOpen` means that there may be more. */
export function exportsOf(text) {
  const names = new Set(), stars = [];
  for (const [, , list] of text.matchAll(/\bexport\s*(type\s*)?\{([^}]*)\}/g)) for (const [, as] of pairs(list)) names.add(as);
  for (const [, alias, , from] of text.matchAll(/\bexport\s*\*\s*(?:as\s+([\w$]+)\s*)?from\s*(["'])([^"'\n]+)\2/g)) { if (alias) names.add(alias); else stars.push(from); }
  for (const [, name] of text.matchAll(/\bexport\s+(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s+([\w$]+)/g)) names.add(name);
  if (/\bexport\s+default\b/.test(text)) names.add('default');
  return { names, stars, isOpen: /\bexport\s+(?:const|let|var)\s*(?:[{[]|[\w$]+\s*=[^;{(\n]*,)|\bmodule\.exports\b/.test(text) };
}
