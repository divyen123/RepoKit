import { addressOf, contentOf, fileAt, here, mapped, mappedCss, mappedHtml, mappedSet, noteServer } from './files.js';
import { go } from './place.js';
import { HOME, changed, counted, real, busy } from './real.js';

// What a page usually finds in a browser and this frame does not have: storage, cookies, and a server that answers.

const define = (on, key, how) => { try { Object.defineProperty(on, key, { configurable: true, ...how }); } catch { /* this browser does not allow it */ } };
const never = () => new Promise(() => {});

/** Storage that is gone when the page closes. */
function memory() {
  const kept = new Map(), own = { getItem: (key) => kept.get(String(key)) ?? null, setItem: (key, value) => { kept.set(String(key), String(value)); }, removeItem: (key) => { kept.delete(String(key)); }, clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null };
  return new Proxy(own, {
    get: (target, key) => (key === 'length' ? kept.size : key in target ? target[key] : kept.get(key)), set: (_, key, value) => { kept.set(String(key), String(value)); return true; },
    deleteProperty: (_, key) => { kept.delete(key); return true; }, has: (target, key) => key in target || kept.has(key), ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: (_, key) => (kept.has(key) ? { value: kept.get(key), enumerable: true, configurable: true, writable: true } : undefined),
  });
}

function quietSocket(states) {
  return class extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; } send() {} close() { this.readyState = states; } static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3; };
}

export function installStorage() {
  define(window, 'localStorage', { value: memory() });
  define(window, 'sessionStorage', { value: memory() });
  let cookies = [];
  define(Document.prototype, 'cookie', { get: () => cookies.join('; '), set: (value) => { const [pair] = String(value).split(';'), name = pair.split('=')[0]; cookies = [...cookies.filter((one) => one.split('=')[0] !== name), pair]; } });
  define(navigator, 'serviceWorker', { value: { controller: null, ready: never(), register: never, getRegistration: async () => undefined, getRegistrations: async () => [], addEventListener() {}, removeEventListener() {} } });
  navigator.sendBeacon = () => true;
  window.open = (url) => { if (url) go(url); return null; };
  window.WebSocket = quietSocket(3);
  window.EventSource = quietSocket(2);
  const RealWorker = window.Worker;
  window.Worker = class { constructor(url, how) { return /^(?:blob|data):/.test(String(url)) ? new RealWorker(url, how) : Object.assign(new EventTarget(), { postMessage() {}, terminate() {} }); } };
}

const TYPES = { json: 'application/json', svg: 'image/svg+xml', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml', html: 'text/html', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };
/** Requests get the files of the project. External requests stay inside the sandbox. */
export function installRequests() {
  window.fetch = (input, init) => counted(async () => {
    const isRequest = input instanceof Request, method = (init?.method || (isRequest ? input.method : 'GET')).toUpperCase(), isRead = /^(?:GET|HEAD)$/.test(method), url = new URL(isRequest ? input.url : String(input), here.url);
    if (/^(?:data|blob):$/.test(url.protocol)) return real.fetch(input, init);
    if (url.origin === HOME) {
      const file = isRead && fileAt(url);
      if (!file) noteServer(url);
      return file ? new Response(contentOf(file), { status: 200, headers: { 'content-type': contentOf(file).type || TYPES[file.split('.').pop().toLowerCase()] || 'application/octet-stream' } }) : new Response('', { status: 404, statusText: 'Not Found' });
    }
    noteServer(url);
    throw new TypeError('Failed to fetch');
  });
  const { open, send } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, address, ...rest) {
    const url = new URL(address, here.url), isRead = /^(?:GET|HEAD)$/i.test(method), file = isRead && fileAt(url), isRefused = !file && !/^(?:data|blob):$/.test(url.protocol);
    if (isRefused) noteServer(url);
    return open.call(this, isRead ? method : 'GET', file ? addressOf(file) : isRefused ? 'blob:null/none' : url.href, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) { busy.requests += 1; this.addEventListener('loadend', () => { busy.requests -= 1; changed(); }); return send.call(this, body); };
}

/** Addresses that scripts write into the page. */
export function installAddresses() {
  const swap = (type, key, how = mapped) => { const own = type && Object.getOwnPropertyDescriptor(type.prototype, key); if (own?.set) Object.defineProperty(type.prototype, key, { ...own, set(value) { own.set.call(this, how(value)); } }); };
  for (const [type, key] of [[HTMLImageElement, 'src'], [HTMLSourceElement, 'src'], [HTMLMediaElement, 'src'], [HTMLVideoElement, 'poster'], [HTMLScriptElement, 'src'], [HTMLEmbedElement, 'src'], [HTMLObjectElement, 'data'], [HTMLTrackElement, 'src']]) swap(type, key);
  for (const type of [HTMLImageElement, HTMLSourceElement]) swap(type, 'srcset', mappedSet);
  swap(HTMLImageElement, 'loading', () => 'eager');
  const isLoaded = (el, name) => (/^(?:src|poster|data)$/.test(name) && !/^(?:iframe|input)$/.test(el.localName)) || (/^(?:href|xlink:href)$/.test(name) && /^(?:image|use|feimage|link)$/i.test(el.localName));
  const fit = (el, name, value) => { const key = String(name).toLowerCase(); return isLoaded(el, key) ? mapped(value) : key === 'srcset' ? mappedSet(value) : key === 'style' ? mappedCss(String(value)) : key === 'loading' ? 'eager' : value; };
  const { setAttribute, setAttributeNS, insertAdjacentHTML } = Element.prototype;
  Element.prototype.setAttribute = function (name, value) { return setAttribute.call(this, name, fit(this, name, value)); };
  Element.prototype.setAttributeNS = function (space, name, value) { return setAttributeNS.call(this, space, name, fit(this, name, value)); };
  Element.prototype.insertAdjacentHTML = function (where, html) { return insertAdjacentHTML.call(this, where, mappedHtml(html)); };
  for (const [on, key] of [[Element.prototype, 'innerHTML'], [Element.prototype, 'outerHTML'], [ShadowRoot.prototype, 'innerHTML']]) { const own = Object.getOwnPropertyDescriptor(on, key); if (own?.set) Object.defineProperty(on, key, { ...own, set(value) { own.set.call(this, this instanceof HTMLStyleElement ? mappedCss(String(value)) : mappedHtml(value)); } }); }
  const { insertRule } = CSSStyleSheet.prototype, { getContext } = HTMLCanvasElement.prototype;
  CSSStyleSheet.prototype.insertRule = function (rule, at) { return insertRule.call(this, mappedCss(rule), at); };
  // What the graphics card has drawn can only be copied while it is kept.
  HTMLCanvasElement.prototype.getContext = function (kind, how) { return getContext.call(this, kind, /webgl/.test(kind) ? { ...how, preserveDrawingBuffer: true } : how); };
}

/** Notes that the page changes, and gives styles that scripts set one by one, such as style.backgroundImage, their real addresses. */
export function watchPage() {
  const settle = (el) => { const css = el.getAttribute?.('style'); if (css && /url\(/.test(css)) { const next = mappedCss(css); if (next !== css) el.setAttribute('style', next); } };
  // A part that changes all the time, such as a slider, a counter or words that type themselves, says nothing about how far the page is.
  const often = new WeakMap(), isNew = ({ target }) => { const times = (often.get(target) || 0) + 1; often.set(target, times); return times < 12; };
  new real.Observer((list) => {
    if (list.map(isNew).includes(true)) changed();
    for (const { type, target, addedNodes } of list) { if (type === 'attributes') settle(target); else for (const node of addedNodes) if (node.nodeType === 1) { settle(node); if (/url\(/.test(node.innerHTML || '')) node.querySelectorAll('[style*="url("]').forEach(settle); } }
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'src', 'hidden', 'data-state', 'aria-hidden'] });
}
