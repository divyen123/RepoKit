import { HOME, noteError } from './real.js';

// The files of the project, as the page sees them. Nothing is served anywhere: each one gets an address that only works in this frame.

const files = new Map(), low = new Map(), addresses = new Map(), names = new Map();
export const missing = new Set();
/** What the page asked a server for that is not running here. */
export const unanswered = new Set();
let root = '';

export function addFiles(list, top) {
  if (top !== undefined) root = top;
  for (const [path, blob] of list) { files.set(path, blob); low.set(path.toLowerCase(), path); }
}
export function addressOf(path) {
  if (!files.has(path)) { missing.add(path); return 'data:,'; }
  if (!addresses.has(path)) { const address = URL.createObjectURL(files.get(path)); addresses.set(path, address); names.set(address, path); }
  return addresses.get(path);
}
/** `rk-asset:src/logo.png`, for a copy that has to work outside of this frame. */
export const nameOf = (address) => (names.has(address) ? `rk-asset:${encodeURI(names.get(address))}` : null);
export const contentOf = (path) => files.get(path);

/** The page's own address. Moves when the page changes it. */
export const here = { url: new URL(HOME) };
/** The project's file behind an address of the page, or null. */
export function fileAt(url) {
  if (url.origin !== HOME) return null;
  let path; try { path = decodeURIComponent(url.pathname).slice(1); } catch { path = url.pathname.slice(1); }
  const top = root ? `${root}/` : '';
  for (const option of [`${top}public/${path}`, `${top}${path}`, path, `${top}static/${path}`]) { if (files.has(option)) return option; const other = low.get(option.toLowerCase()); if (other) return other; }
  return null;
}

const FIXED = /^(?:data:|blob:|about:|javascript:|mailto:|tel:|#)/i;
const COUNTERS = /(?:googletagmanager|google-analytics|googlesyndication|doubleclick|connect\.facebook|hotjar|clarity\.ms|segment\.(?:com|io)|mixpanel|plausible\.io|posthog|fullstory|hs-scripts|cloudflareinsights)/;
/** A file such as /models/car.glb is part of the project. Everything else is a question to a server. */
const isFile = (path) => /\.[a-z\d]{2,5}$/i.test(path) && !/^\/api\/|\.(?:php|aspx?|jsp|cgi)$/i.test(path);
export const noteServer = (url) => { if (url.origin === HOME) (isFile(url.pathname) ? missing : unanswered).add(url.pathname); else if (!COUNTERS.test(url.hostname)) unanswered.add(url.host + url.pathname); };

/** Off while the page is copied: the copy keeps the names of the files. */
export const mapping = { isOn: true };
/** What the browser should load instead of an address that the page writes. */
export function mapped(raw) {
  const text = String(raw).trim();
  if (!mapping.isOn || !text || FIXED.test(text)) return raw;
  if (text.startsWith('rk-asset:')) return addressOf(decodeURI(text.match(/^rk-asset:([^#?]+)/)[1])) + (text.match(/#.*$/)?.[0] || '');
  let url; try { url = new URL(text, here.url); } catch { return raw; }
  if (url.origin !== HOME) { noteServer(url); return 'data:,'; }
  const file = fileAt(url);
  if (file) return addressOf(file) + url.hash;
  missing.add(url.pathname);
  return 'data:,';
}
export const mappedSet = (value) => String(value).split(/,\s+/).map((part) => { const [url, ...size] = part.trim().split(/\s+/); return [mapped(url), ...size].join(' '); }).join(', ');
export const mappedCss = (css) => (/url\(/.test(css) ? css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*?))\s*\)/g, (whole, a, b, c) => { const href = a ?? b ?? c; return !href || FIXED.test(href) ? whole : `url("${mapped(href)}")`; }) : css);
export const mappedHtml = (html) => String(html).replace(/(\s)(src|poster|srcset|style|data|xlink:href|loading)(\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi, (whole, gap, name, equals, a, b) => {
  const value = a ?? b, key = name.toLowerCase();
  if (key === 'loading') return gap;
  if (!value || FIXED.test(value)) return whole;
  const next = key === 'style' ? mappedCss(value.replace(/&quot;/g, "'")).replace(/"/g, "'") : key === 'srcset' ? mappedSet(value) : mapped(value);
  return `${gap}${name}${equals}"${next}"`;
});
/** Puts the real addresses where RepoKit wrote `rk-asset:…`. */
export const filled = (text) => text.replace(/rk-asset:([^\s"'`)\\<>#?&]+)/g, (_, path) => { try { return addressOf(decodeURI(path)); } catch (error) { noteError(error.message); return 'data:,'; } });
