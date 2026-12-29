import { here } from './files.js';
import { HOME, real, tell } from './real.js';

// An address, a history and a window that behave like those the page would have on its own site.

const entries = [];
let at = 0;
export function setPlace(address) { here.url = new URL(address, HOME); entries.splice(0, Infinity, { url: here.url, state: null }); at = 0; }
const put = (url, state) => { here.url = url; entries.splice(at += 1, Infinity, { url, state }); };
function toPart(hash) { let el = null; try { el = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* not a name */ } if (el) el.scrollIntoView(); }

/** What happens when the page wants to go somewhere: a part of itself, another page of the project, or another site. */
export function go(raw) {
  let url; try { url = new URL(raw, here.url); } catch { return; }
  if (url.origin !== HOME) { if (/^https?:$/.test(url.protocol)) tell({ type: 'away', url: url.href }); return; }
  if (url.pathname === here.url.pathname && url.search === here.url.search && url.hash) { put(url, null); window.dispatchEvent(new HashChangeEvent('hashchange')); toPart(url.hash); return; }
  tell({ type: 'go', address: url.pathname + url.search + url.hash });
}

export const place = { assign: go, replace: go, reload: () => tell({ type: 'go', address: here.url.pathname + here.url.search }), toString: () => here.url.href, ancestorOrigins: [] };
for (const key of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) {
  Object.defineProperty(place, key, { enumerable: true, get: () => here.url[key], set(value) { if (key === 'href') { go(value); return; } const next = new URL(here.url); next[key] = value; go(next.href); } });
}
export const past = {
  scrollRestoration: 'auto',
  get length() { return entries.length; },
  get state() { return entries[at]?.state ?? null; },
  pushState(state, _, url) { put(url === undefined || url === null ? here.url : new URL(url, here.url), state); },
  replaceState(state, _, url) { if (url !== undefined && url !== null) here.url = new URL(url, here.url); entries[at] = { url: here.url, state }; },
  go(by = 0) { const entry = entries[at + by]; if (!entry || !by) return; at += by; here.url = entry.url; real.setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate', { state: entry.state })), 0); },
  back() { past.go(-1); },
  forward() { past.go(1); },
};

const bound = new Map();
/** The window that modules get. Everything is the real one except the address and the past. */
export const view = new Proxy(window, {
  get(target, key) {
    if (key === 'location') return place;
    if (key === 'history') return past;
    if (key === 'window' || key === 'self' || key === 'globalThis' || key === 'parent' || key === 'top' || key === 'frames') return view;
    const value = Reflect.get(target, key, target);
    // The browser's own functions refuse to work on anything but the real window.
    if (typeof value !== 'function' || value.prototype) return value;
    if (!bound.has(value)) bound.set(value, /\[native code\]/.test(Function.prototype.toString.call(value)) ? value.bind(target) : value);
    return bound.get(value);
  },
  set(target, key, value) { if (key === 'location') { go(value); return true; } return Reflect.set(target, key, value, target); },
});
Object.assign(window, { __rk_window: view, __rk_location: place, __rk_history: past });
Object.defineProperty(Document.prototype, 'defaultView', { configurable: true, get: () => view });

/** Links open inside RepoKit, and forms send nothing. Listens last, so the page's own code comes first. */
export function followLinks() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented) return;
    event.preventDefault();
    const href = link.getAttribute('href');
    if (href.startsWith('#')) { const url = new URL(href, here.url); if (url.hash) go(url.href); else window.scrollTo({ top: 0 }); } else if (!/^(?:mailto|tel|javascript):/i.test(href)) go(link.href);
  });
  document.addEventListener('submit', (event) => { if (!event.defaultPrevented) event.preventDefault(); });
}
