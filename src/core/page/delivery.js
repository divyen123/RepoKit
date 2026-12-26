import { resolvePath } from './files.js';
import { originalPlace } from './sourceMap.js';

// A page that the bookmark sent. It comes from outside, so its shape is checked before anything uses it.

const MOST = 80_000_000; // characters
const number = (value, low, high, other) => (Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : other);
const text = (value, length) => (typeof value === 'string' ? value.slice(0, length) : '');

/** The file a source map means, seen from the address of the built file. */
function fileOf(source, url) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(source) || source.startsWith('/')) return source;
  let from = url;
  try { from = new URL(url).pathname; } catch { /* not an address, such as webpack-internal */ }
  return resolvePath(from.replace(/^\//, ''), source);
}

/** Turns what the bookmark sent into a page, or throws with a message for the user. */
export function readDelivery(sent) {
  if (sent?.error) throw new Error(`The page could not be copied: ${text(sent.error, 200)}`);
  if (typeof sent?.html !== 'string' || !sent.html) throw new Error('The bookmark sent something RepoKit can’t read. Add the bookmark again.');
  if (sent.html.length > MOST) throw new Error('This page is too big to copy. Try a page with fewer pictures.');
  const maps = sent.maps && typeof sent.maps === 'object' ? sent.maps : {};
  const places = (Array.isArray(sent.frames) ? sent.frames : []).map((frame) => {
    if (!Array.isArray(frame) || typeof frame[0] !== 'string') return null;
    const [url, line, column] = frame, place = Object.hasOwn(maps, url) ? originalPlace(maps[url], line, column) : null;
    if (place) return `${fileOf(place.file, url)}:${place.line}:${place.column}`;
    // Without a source map only the file is certain, because the lines are those of the built code.
    let path = url;
    try { path = new URL(url).pathname; } catch { /* keep it as it is */ }
    return path;
  });
  const html = sent.html.replace(/ data-rk-at="(\d+)"/g, (_, i) => (places[i] ? ` data-rk-src="${places[i].replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : ''));
  const notes = sent.notes || {};
  return {
    source: 'bookmark',
    title: text(sent.title, 200) || text(sent.url, 200) || 'Your page',
    url: text(sent.url, 500),
    html,
    width: number(sent.width, 280, 4000, 1440),
    height: number(sent.height, 300, 3000, 900),
    failed: (Array.isArray(sent.failed) ? sent.failed : []).slice(0, 50).map((item) => ({ url: text(item?.url, 500), status: number(item?.status, 0, 999, 0) })),
    missing: (Array.isArray(notes.missing) ? notes.missing : []).slice(0, 50).map((item) => text(item, 300)),
    shadow: number(notes.shadow, 0, 1e6, 0),
  };
}
