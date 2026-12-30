import { redactSecrets } from '../secretLinter.js';

// What the helper knows about a request, and what that says about the page:
// { id, method, url, operation, headers, body, sentAt, endAt, status, error, isAborted, touched, isLate, by, answer,
//   waiting: { isSeen, text }, after: { was, now, isSeen, isBlank }, thrown: [text], jump: { score, isExpected, parts: [{ name, by }] } }

const QUIET_HEADERS = /^(?:authorization|cookie|x-api-key|x-auth.*|.*token.*|.*secret.*)$/i, JUMP = 0.1, FAR = 60;

const QUIET_NAME = '[\\w-]*(?:passw(?:or)?d|secret|token|api_?-?key|authorization|session|cvc|card_?number)[\\w-]*';
const QUIET_VALUE = new RegExp(`("${QUIET_NAME}"\\s*:\\s*)(?:"(?:[^"\\\\]|\\\\.)*"|[\\d.]+)`, 'gi'), QUIET_PARAM = new RegExp(`((?:^|[?&])${QUIET_NAME}=)[^&#\\s]+`, 'gi');

/** Text that others may read: passwords, keys and tokens are taken out. */
export const hideSecrets = (text) => redactSecrets(text).text.replace(QUIET_VALUE, '$1"[hidden]"').replace(QUIET_PARAM, '$1[hidden]');

const quoted = (text) => `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`;
const inQuotes = (text) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;

/** The request as code for the console. Headers a browser sets by itself are left out. */
export function asFetch({ method, url, headers = {}, body }, isPublic = false) {
  const names = Object.keys(headers).filter((name) => !/^(?:accept-encoding|connection|content-length|cookie|host|origin|referer|user-agent|sec-.*)$/i.test(name));
  const lines = [];
  if (method !== 'GET') lines.push(`  method: ${inQuotes(method)},`);
  if (names.length) lines.push('  headers: {', ...names.map((name) => `    ${inQuotes(name)}: ${inQuotes(isPublic && QUIET_HEADERS.test(name) ? '[hidden]' : headers[name])},`), '  },');
  if (body) lines.push(`  body: ${inQuotes(isPublic ? hideSecrets(body) : body)},`);
  lines.push("  credentials: 'include',");
  return `await fetch(${inQuotes(isPublic ? hideSecrets(url) : url)}, {\n${lines.join('\n')}\n});`;
}

/** What is wrong and what is right in how the page dealt with this request: [{ tone, text, fix }]. */
export function verdictsOf(request) {
  const { waiting, after, thrown = [], jump, isLate, isAborted, status, error, touched = [] } = request, list = [], wrong = (text, fix = null) => list.push({ tone: 'wrong', text, fix }), right = (text) => list.push({ tone: 'right', text });
  const isOver = request.endAt !== undefined, hasFailed = isOver && !isAborted && (Boolean(error) || status >= 400 || (touched.includes('answer') && thrown.length > 0));
  if (waiting && touched.includes('wait')) {
    if (waiting.isSeen) right(waiting.text ? `While it waits, the page says ${quoted(waiting.text)}.` : 'While it waits, something on the page changes.');
    else wrong('Nothing on the page shows that it is waiting.');
  }
  if (isLate) {
    if (isAborted) right('The page stopped the old request, so the old answer can’t do harm.');
    else if (after?.now && after.now !== after.was) wrong(`The old answer came last, and the page took it: ${after.was ? `${quoted(after.was)} became ` : 'now it says '}${quoted(after.now)}.`, 'race');
    else if (after) right('The old answer came last, and the page ignored it.');
  }
  if (hasFailed && after) {
    if (thrown.length) wrong(`The page did not expect this: ${thrown[0]}`, 'catch');
    if (after.isBlank) wrong('The whole page went blank.', 'catch');
    else if (after.now) (thrown.length ? () => {} : right)(`The page says ${quoted(after.now)}.`);
    else if (!after.isSeen && !request.retriedImmediately) wrong(waiting?.isSeen ? 'It failed, and the page still looks as if it is loading.' : 'It failed, and the page says nothing about it.', thrown.length ? null : 'catch');
  }
  // Right after a click or a key, a page may move: people expect it then. Not when they had to wait.
  if (jump && (jump.score >= JUMP || jump.parts.some(({ by }) => by >= FAR))) {
    if (touched.includes('wait') || !jump.isExpected) wrong(`The page jumped when the answer came${jump.parts.length ? `: ${jump.parts.map(({ name, by }) => `${name} moved ${by}px`).join(', ')}` : ''}. Its layout shift is ${jump.score.toFixed(2)}, and up to 0.1 counts as good.`, 'jump');
  } else if (jump && !isLate && !hasFailed && touched.includes('wait') && after) right('Nothing jumped when the answer came.');
  return list;
}

/** An example for each kind of mistake, in the words of the request it belongs to. */
export function fixFor(kind, { url, method }) {
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0] || '/';
  if (kind === 'race') return { title: 'Stop the old request before you send a new one', before: `const res = await fetch('${path}?…');\nshow(await res.json());`, after: `useEffect(() => {\n  const old = new AbortController();\n  fetch('${path}?…', { signal: old.signal })\n    .then((res) => res.json())\n    .then(show, (error) => { if (error.name !== 'AbortError') showError(error); });\n  return () => old.abort();\n}, [query]);` };
  if (kind === 'catch') return { title: 'Say what went wrong', before: `const res = await fetch('${path}'${method === 'GET' ? '' : ', …'});\nshow(await res.json());`, after: `try {\n  const res = await fetch('${path}'${method === 'GET' ? '' : ', …'});\n  if (!res.ok) throw new Error(\`Status \${res.status}\`);\n  show(await res.json());\n} catch (error) {\n  showError('That did not work. Try again.');\n} finally {\n  setLoading(false);\n}` };
  return { title: 'Keep the room free while it loads', before: '{data && <List items={data} />}', after: '<div style={{ minHeight: 320 }}>\n  {data ? <List items={data} /> : <Skeleton />}\n</div>' };
}

export function shortAddress(url, home = '') {
  try { const { origin, pathname, search } = new URL(url); return `${origin === home ? '' : origin.replace(/^https?:\/\//, '')}${pathname}${decodeURIComponent(search)}`; } catch { return url; }
}

/** A different search or GraphQL input isn't a retry. Ignore requests which were already in flight. */
export function matchesRetry(first, item) {
  return item.sentAt >= first.endAt && item.method === first.method && item.url === first.url
    && item.operation === first.operation && item.body === first.body && !item.touched?.length;
}

/** Observe retries without ever replaying a request. */
export function retryStatus(requests, armed) {
  if (armed) return { title: 'Waiting for a match', text: 'The next matching request gets a 500. After that, requests go through normally.' };
  const index = requests.findLastIndex((item) => item.failedOnce);
  if (index < 0) return null;
  const first = requests[index];
  const target = `${first.method} ${first.operation || hideSecrets(first.url.split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/, ''))}`;
  if (first.isAborted) return { title: 'Test stopped', text: `The app cancelled ${target}.` };
  if (first.endAt === undefined) return { title: 'Simulating a 500', text: target };
  const attempts = requests.slice(index + 1).filter((item) => matchesRetry(first, item));
  if (!attempts.length) return { title: 'Waiting for a retry', text: `${target} got a simulated 500. Retry in your app. RepoKit never resends a request.` };
  const success = attempts.filter((item) => item.endAt !== undefined && !item.isAborted && !item.error && item.status >= 200 && item.status < 300)
    .sort((a, b) => a.endAt - b.endAt)[0];
  if (!success) {
    const last = attempts.at(-1);
    if (last.endAt === undefined) return { title: 'Retry in progress', text: target };
    const reason = last.isAborted ? 'was cancelled' : last.status ? `returned ${last.status}` : 'got no answer';
    return { title: 'No successful retry yet', text: `${target} ${reason}.`, tone: 'wrong' };
  }
  const ms = Math.round(success.endAt - first.endAt);
  const time = ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
  const title = `Retry returned ${success.status} · ${time} after the 500`;
  if (success.after?.isBlank || success.thrown?.length) {
    return { title, text: `${target} succeeded but the page ${success.after?.isBlank ? 'went blank' : 'raised an error'}.`, tone: 'wrong' };
  }
  const change = success.after?.now || success.after?.isSeen;
  const effect = !success.after ? 'Checking the page…' : change ? 'The page changed.' : 'No visible change detected.';
  return { title, text: `${target} · ${effect}`, tone: 'right' };
}

/** The first line that is new on the screen, and the one that was there instead. */
export function lineChange(before, after) {
  const old = new Set(before), now = after.filter((line) => !old.has(line)), kept = new Set(after), was = before.filter((line) => !kept.has(line));
  return { was: was[0] || '', now: now[0] || '' };
}
