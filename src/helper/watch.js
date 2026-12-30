import { isData, leversFor, operationOf, questionOf } from '../core/helper/chaos.js';
import { lineChange, matchesRetry } from '../core/helper/requests.js';
import { crashesSince } from './errors.js';
import { changeSince, jumpSince, now, readLines } from './screen.js';
import { linesOf } from './sources.js';

// Sees every request of the page: who sent it, what came back, and what the page did with the answer. Where no service
// worker passes the requests on, the levers work from here.

const MOST = 60, LOOK_WHILE = 350, LOOK_AFTER = 450, LONGEST = 6000;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

function bodyText(body) {
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof FormData) return `[form with ${[...new Set(body.keys())].join(', ')}]`;
  return body ? `[${body.constructor?.name || 'data'}${body.size ? `, ${body.size} bytes` : ''}]` : '';
}
const readable = (type) => /json|text|xml|javascript|form/.test(type) && !/event-stream/.test(type);

/** `isElsewhere()` says that a service worker pulls the levers. `onChange(request)` gets every request again when more is known. */
export function watchRequests({ chaos, isElsewhere, onChange }) {
  const list = [], { fetch: realFetch, XMLHttpRequest: Xhr } = window;
  let next = 1;
  let pendingFailure = null;

  function start({ method, url, headers, body }) {
    const sent = { id: next++, method: method.toUpperCase(), url, headers, body: body.slice(0, LONGEST), operation: operationOf(body), sentAt: now(), started: Date.now(), endAt: undefined, touched: [], thrown: [] };
    sent.touched = leversFor(sent, chaos.levers); sent.question = questionOf(sent);
    // A fast retry can replace the error message before the usual observation window ends.
    if (pendingFailure && matchesRetry(pendingFailure.sent, sent)) {
      pendingFailure.sent.retriedImmediately = true;
      pendingFailure.observe();
    }
    list.push(sent); if (list.length > MOST) list.shift();
    linesOf(new Error().stack).then(([by]) => { if (by) { sent.by = by; onChange(sent); } });
    const before = readLines();
    setTimeout(() => {
      if (sent.endAt !== undefined) return;
      const change = changeSince(sent.sentAt - 60);
      sent.waiting = { isSeen: change.isSeen, text: change.isSeen ? lineChange(before, readLines()).now || change.text : '' }; onChange(sent);
    }, LOOK_WHILE);
    onChange(sent);
    return sent;
  }
  /** `body` is a promise of the text that came back. The page has not seen the answer yet when this is called. */
  async function finish(sent, result, body = null) {
    if (sent.endAt !== undefined) return;
    const since = now(), before = readLines(), isNewer = (other) => other.question === sent.question && other.id > sent.id;
    Object.assign(sent, result, { endAt: since });
    sent.isLate = !sent.isAborted && list.some((other) => isNewer(other) && other.endAt !== undefined && !other.isAborted && !other.error);
    function observe() {
      if (pendingFailure?.sent === sent) pendingFailure = null;
      if (sent.isAborted) sent.isLate = list.some(isNewer);
      const lines = readLines();
      sent.after = { ...lineChange(before, lines), isSeen: changeSince(since).isSeen, isBlank: before.length > 0 && !lines.length };
      sent.thrown = crashesSince(since);
      sent.jump = jumpSince(since);
    }
    if (sent.failedOnce) pendingFailure = { sent, observe };
    onChange(sent);
    const answer = await body?.catch(() => '');
    if (answer) sent.answer = answer.slice(0, LONGEST);
    await wait(LOOK_AFTER);
    if (!sent.after) observe();
    onChange(sent);
  }

  const stopped = (signal) => new Promise((_, reject) => { const stop = () => reject(signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')); if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); });

  window.fetch = function fetch(input, init) {
    let sent = null;
    try {
      const isRequest = input instanceof Request, url = new URL(isRequest ? input.url : input, document.baseURI).href;
      if (!isData(url)) return realFetch.call(window, input, init);
      sent = start({ method: init?.method || (isRequest ? input.method : 'GET'), url, headers: Object.fromEntries(new Headers(init?.headers || (isRequest ? input.headers : undefined))), body: bodyText(init?.body) });
    } catch { return realFetch.call(window, input, init); }
    const signal = init?.signal || (input instanceof Request ? input.signal : null), send = () => realFetch.call(window, input, init), isOurs = sent.touched.length && !isElsewhere(), answer = isOurs ? chaos.handle(sent, send) : send();
    answer.catch(() => {});
    return (isOurs && signal ? Promise.race([answer, stopped(signal)]) : answer).then((response) => {
      const type = response.headers.get('content-type') || '';
      finish(sent, { status: response.status, type }, response.type !== 'opaque' && readable(type) ? response.clone().text() : null);
      // Chrome keeps quiet about broken JSON that nobody catches, unless a script reads it.
      if (sent.touched.includes('answer')) response.json = async function json() { return JSON.parse(await this.text()); };
      return response;
    }, (error) => { finish(sent, { error: error?.message || 'The request failed', isAborted: Boolean(signal?.aborted) || error?.name === 'AbortError' }); throw error; });
  };

  const about = new WeakMap(), real = { ...Object.fromEntries(['open', 'send', 'setRequestHeader', 'abort'].map((name) => [name, Xhr.prototype[name]])) };
  Xhr.prototype.open = function open(method, url, isAsync = true, ...rest) { about.set(this, { method, url: new URL(url, document.baseURI).href, headers: {}, isAsync }); return real.open.call(this, method, url, isAsync, ...rest); };
  Xhr.prototype.setRequestHeader = function setRequestHeader(name, value) { const it = about.get(this); if (it) it.headers[name.toLowerCase()] = String(value); return real.setRequestHeader.call(this, name, value); };
  Xhr.prototype.abort = function abort() { const it = about.get(this); if (it?.play && it.sent.endAt === undefined) { finish(it.sent, { error: 'aborted', isAborted: true }); for (const name of ['abort', 'loadend']) this.dispatchEvent(new ProgressEvent(name)); } return real.abort.call(this); };
  Xhr.prototype.send = function send(body) {
    const it = about.get(this);
    if (!it?.isAsync || !isData(it.url)) return real.send.call(this, body);
    const sent = start({ ...it, body: bodyText(body) });
    it.sent = sent;
    if (!sent.touched.length || isElsewhere()) {
      this.addEventListener('readystatechange', () => { if (this.readyState === 4) finish(sent, this.status ? { status: this.status, type: this.getResponseHeader('content-type') || '' } : { error: 'The request failed' }, Promise.resolve(/^(?:text)?$/.test(this.responseType) ? this.responseText : this.responseType === 'json' ? JSON.stringify(this.response) : '')); });
      this.addEventListener('abort', () => finish(sent, { error: 'aborted', isAborted: true }));
      return real.send.call(this, body);
    }
    // A disturbed one is asked with fetch, and its answer is put into the object the page waits for.
    it.play = true;
    const has = (values) => { for (const [name, value] of Object.entries(values)) Object.defineProperty(this, name, { configurable: true, get: () => value }); }, tell = (...names) => { for (const name of names) this.dispatchEvent(new (name === 'readystatechange' ? Event : ProgressEvent)(name)); };
    chaos.handle(sent, () => realFetch.call(window, it.url, { method: it.method, headers: it.headers, body: /^(?:GET|HEAD)$/i.test(it.method) ? undefined : body, credentials: this.withCredentials ? 'include' : 'same-origin' })).then(async (response) => {
      const text = await response.clone().text();
      if (sent.isAborted) return;
      let value = text;
      if (this.responseType === 'json') { try { value = JSON.parse(text); } catch { value = null; } } else if (this.responseType === 'blob') value = await response.blob(); else if (this.responseType === 'arraybuffer') value = await response.arrayBuffer();
      has({ readyState: 4, status: response.status, statusText: response.statusText, responseURL: it.url, response: value, responseText: text });
      this.getResponseHeader = (name) => response.headers.get(name); this.getAllResponseHeaders = () => [...response.headers].map(([name, item]) => `${name}: ${item}\r\n`).join('');
      finish(sent, { status: response.status, type: response.headers.get('content-type') || '' }, Promise.resolve(text));
      tell('readystatechange', 'load', 'loadend');
    }, () => { if (sent.isAborted) return; has({ readyState: 4, status: 0, response: '', responseText: '' }); finish(sent, { error: 'Failed to fetch' }); tell('readystatechange', 'error', 'loadend'); });
    return undefined;
  };

  return { list, clear: () => { list.length = 0; }, hold: ({ method, url }) => { const sent = list.findLast((other) => other.method === method && other.url === url && other.endAt === undefined); if (sent) { sent.isHeld = true; onChange(sent); } } };
}
