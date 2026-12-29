// Small helpers to find a project's files by the names that a page or a build tool gives them.

export const textOf = (files, path) => { const file = files?.[path]; return typeof file === 'string' ? file : file?.content ?? null; };

/** `../a/b.css` as seen from `pages/index.html`. A leading slash starts at the top. */
export function resolvePath(from, href) {
  const clean = decodeURI(String(href).split(/[?#]/)[0]);
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** The file that a page asks for. Sites often serve a folder such as `public` as their top. */
export function linkedFile(files, from, href) {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return null;
  const path = resolvePath(from, href);
  return [path, ...['public', 'static', 'dist', 'src'].map((folder) => `${folder}/${path}`)].find((option) => textOf(files, option) !== null) ?? null;
}

/**
 * The project file behind a name such as `/src/App.jsx`, `webpack-internal:///./src/App.jsx` or a full path on disk.
 * Null when no file fits, or when several fit equally well.
 */
export function matchFile(paths, reported) {
  const name = decodeURI(String(reported).split('?')[0]).replace(/\\/g, '/').replace(/^[a-z-]+:\/{2,3}(?:[^/]*\/)?(?=\.\/)/i, '').replace(/^(?:\.?\/)+/, '');
  if (!name) return null;
  if (paths.includes(name)) return name;
  const inside = paths.filter((path) => name.endsWith(`/${path}`)).sort((a, b) => b.length - a.length);
  if (inside.length) return inside[0];
  const outside = paths.filter((path) => path.endsWith(`/${name}`));
  return outside.length === 1 ? outside[0] : null;
}

/** Splits `src/App.jsx:12:5` into its parts. The line and column can be missing. */
export function readPlace(text) {
  const found = String(text || '').match(/^(.*?)(?::(\d+))?(?::(\d+))?$/);
  return found?.[1] ? { file: found[1], line: Number(found[2]) || 0, column: Number(found[3]) || 0 } : null;
}

export function lineAt(text, offset) {
  const before = text.slice(0, offset), line = before.split('\n').length;
  return { line, column: offset - before.lastIndexOf('\n') };
}

export function offsetAt(text, line, column) {
  let offset = 0;
  for (let i = 1; i < line; i++) { offset = text.indexOf('\n', offset) + 1; if (!offset) return -1; }
  return offset + column - 1;
}

/** Puts new text over parts of the old. `cuts` are [from, to, text] and must not overlap. */
export function applyCuts(text, cuts) {
  const parts = [];
  let at = 0;
  for (const [from, to, put] of [...cuts].sort((a, b) => b[0] - a[0] || b[1] - a[1]).reverse()) { parts.push(text.slice(at, from), put); at = to; }
  return parts.join('') + text.slice(at);
}
