import { fieldFor } from './fields.js';
import { matchFile, readPlace, textOf } from './files.js';
import { findTag, isJsx } from './tags.js';

// Finds out which column of the database a text on the page comes from, and how long that text can get.

const TEXTS = /^(?:text|long|choice)$/;
/** A column without a limit allows any length. */
const longest = (field) => (field.kind === 'choice' && field.values?.length ? Math.max(...field.values.map((value) => String(value).length)) : field.max ?? Infinity);
export const linkable = (fields) => fields.filter((field) => TEXTS.test(field.kind));

/** `{room.name}` and `{{ booking.guest_name }}` as { owner, name }. Null for everything that is put together by code. */
export function readBinding(inner) {
  const found = inner.trim().match(/^\{\{?\s*((?:\w+\??\.)*\w+)\s*(?:\?\?\s*(?:'[^']*'|"[^"]*"))?\s*\}?\}$/);
  if (!found) return null;
  const names = found[1].split(/\??\./);
  return names.length > 1 ? { owner: names.at(-2), name: names.at(-1) } : null;
}

/** What stands between the tags at a place in the code. */
function bindingAt(files, paths, src) {
  const place = readPlace(src), path = place?.line ? matchFile(paths, place.file) : null, text = path && textOf(files, path);
  if (!text) return null;
  if (isJsx(path)) {
    let tag;
    try { tag = findTag(text, path, place.line, place.column); } catch { return null; }
    const close = tag ? text.indexOf(`</${tag.name}`, tag.end) : -1;
    return close < 0 ? null : readBinding(text.slice(tag.end, close));
  }
  const line = text.split('\n')[place.line - 1] || '', inner = line.match(/>\s*(\{\{?[^<>]*\}?\})\s*</);
  return inner ? readBinding(inner[1]) : null;
}

const flat = (name) => name.replace(/[^a-z0-9]/gi, '').toLowerCase();
/** The stricter limit of the column and of the server's own check on it, because both have to let a text through. */
function limitOf(field, fields) {
  const max = longest(field), owner = flat(field.owner).replace(/s$/, '');
  const check = field.from === 'database' && field.kind !== 'choice' ? fields.find((item) => item.from === 'server' && flat(item.name) === flat(field.name) && item.max < max && flat(item.owner).includes(owner)) : null;
  return check ? { max: check.max, from: `Your server (${check.owner}.${check.name})`, field } : { max, from: `${field.from === 'server' ? 'Your server' : 'Your database'} (${field.owner}.${field.name})`, field };
}

/**
 * `texts` are [{ id, src, link }], where `link` is the same for everything that is built the same way.
 * `chosen` is what a person said: link -> field id, a number, or '' for "no data behind it".
 * Returns id -> { max, from, field, isFound }.
 */
export function limitsFor({ files, fields, texts, chosen = {} }) {
  const limits = {}, paths = Object.keys(files || {}), found = new Map();
  for (const text of texts) {
    const said = chosen[text.link];
    if (said === '') continue;
    if (typeof said === 'number') { limits[text.id] = { max: said, from: 'The length you gave', field: null }; continue; }
    if (said) { const field = fields.find(({ id }) => id === said); if (field) limits[text.id] = limitOf(field, fields); continue; }
    if (!fields.length || !text.src) continue;
    if (!found.has(text.src)) { const binding = bindingAt(files, paths, text.src), field = binding && fieldFor(fields, binding.owner, binding.name); found.set(text.src, field && TEXTS.test(field.kind) ? limitOf(field, fields) : null); }
    if (found.get(text.src)) limits[text.id] = { ...found.get(text.src), isFound: true };
  }
  return limits;
}
