// What is known about a value while a failure is followed. Anything else stays unknown, so it never decides a verdict.
// `about: 'error'` marks a value that tells about the failure. `about: 'gap'` marks one that is only there because of
// it, such as the null that a catch block returns.

export const UNKNOWN = Object.freeze({});
export const known = (value, about) => ({ known: true, value, about });
export const NOTHING = Object.freeze(known(undefined));
export const GAP = Object.freeze(known(undefined, 'gap'));
const TEXT = Object.freeze({ truthy: true, about: 'error' });

/** Names of variables, setters and fields that hold an error, such as `loadError`, `setErr` or `isFailed`. */
export const isErrorName = (name) => /error|fail|problem|offline|invalid|denied/i.test(name) || /(?:^|[a-z_])Errs?(?![a-z])|(?:^|_)errs?(?![a-z])/.test(name);
export const ERROR_TEXT = /error|fail|\berr\b|could ?n[o'’]?t|could not|can ?not|can['’]t|unable|wrong|\bagain\b|offline|problem|unavailable|\blost\b|\bdown\b|denied|not (?:saved|loaded|sent|found|working|available)|oops|sorry|timed? ?out|unreachable|disconnected/i;

/** true, false, or null when it cannot be known. */
export function isTrue(value) {
  if (value.known) return Boolean(value.value);
  return value.props || value.items || value.each || value.promise || value.fn || value.truthy ? true : null;
}

export function get(value, name) {
  if (value.known) return value.value === null || value.value === undefined ? known(undefined, value.about) : UNKNOWN;
  if (value.items) return typeof name === 'number' ? value.items[name] || NOTHING : name === 'length' ? known(value.items.length, value.about) : UNKNOWN;
  if (value.each) return name === 'length' ? { truthy: true, about: value.about } : typeof name === 'number' ? value.each : UNKNOWN;
  if (value.props) return Object.hasOwn(value.props, name) ? value.props[name] : value.rest || known(undefined, value.about && 'gap');
  return value.about === 'error' ? { about: 'error' } : UNKNOWN;
}

/** The error that a failed call throws. A server that answered has a status and a body. */
export function failure(status = 0, body = UNKNOWN) {
  const code = status ? known(status, 'error') : known(undefined, 'error');
  return { about: 'error', raw: true, rest: { about: 'error' }, props: {
    name: { ...TEXT, never: /abort|cancel|zod|valid|cast|token|syntax|duplicate/i }, message: TEXT, status: code, statusCode: code,
    code: { ...TEXT, never: /^(?!E[A-Z]+$|ERR_|P10|08|57)/ },
    response: status ? { about: 'error', rest: UNKNOWN, props: { status: code, data: body, statusText: TEXT } } : code } };
}

/** What a server sends with a failure: `{ error: '…' }`. Any other field is missing from it. */
export const errorBody = () => ({ body: true, rest: GAP, props: { error: TEXT, message: TEXT, errors: TEXT, detail: TEXT, msg: TEXT,
  ok: known(false, 'error'), success: known(false, 'error'), status: { about: 'error' } } });

/** The answer that `fetch` gives. `body` is null for the page that a host shows while the server is down. */
export function reply(status, body) {
  const fine = status < 400;
  return { reply: true, body, rest: UNKNOWN, props: { ok: known(fine, fine ? undefined : 'error'), status: known(status, fine ? undefined : 'error'), statusText: TEXT } };
}

/** What `useQuery` and similar hooks give back when their request fails, or when it gave them something. */
export function queryResult({ error, data = GAP }) {
  const failed = Boolean(error), about = failed ? 'error' : undefined;
  return { rest: UNKNOWN, props: { data, error: error || NOTHING, isError: known(failed, about), failureReason: error || NOTHING,
    status: failed ? known('error', 'error') : known('success'), isSuccess: known(!failed, about), isLoading: known(false), isPending: known(false),
    isFetching: known(false), isLoadingError: known(failed, about), loading: known(false) } };
}

const matching = { '===': (a, b) => a === b, '==': (a, b) => a == b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b }; // eslint-disable-line eqeqeq

export function compare(operator, a, b) {
  const about = a.about || b.about, negated = operator[0] === '!', test = negated ? operator.replace('!', '=') : operator;
  if (!matching[test]) return UNKNOWN;
  if (a.known && b.known) return known(matching[test](a.value, b.value) !== negated, about);
  const [open, sure] = a.known ? [b, a] : [a, b];
  const differs = sure.known && test[0] === '=' && test[1] === '=' && (open.never?.test(String(sure.value)) || (!sure.value && isTrue(open)));
  return differs ? known(negated, about) : { about };
}

/** One value for two that are both possible. */
export function merge(a, b) {
  if (a === b) return a;
  if (a.promise?.fails || b.promise?.fails) return a.promise?.fails ? a : b;
  return { truthy: (isTrue(a) && isTrue(b)) || undefined, about: [a.about, b.about].includes('error') ? 'error' : a.about || b.about, text: [a, b].map(textOf).join(' ').trim() };
}

export const textOf = (value) => (typeof value.value === 'string' ? value.value : value.text || '');
const parts = (value) => [...Object.values(value.props || {}), ...(value.items || []), ...(value.each ? [value.each] : [])];

/** Does a value carry the failure in some way? Then it is worth following. */
export function matters(value, depth = 0) {
  return Boolean(value.about || value.promise || value.reply || value.body) || (depth < 3 && parts(value).some((part) => matters(part, depth + 1)));
}

export const isEmpty = (value) => isTrue(value) === false || value.items?.length === 0 || (value.props && !Object.keys(value.props).length && !value.rest);

/** 1 when part of a value came from somewhere else after the failure, -1 when part of it is there because of the failure. */
function source(value, depth = 0) {
  if (value.about || isEmpty(value)) return -1;
  if (value.known || depth > 3) return 0;
  const all = parts(value).map((part) => source(part, depth + 1));
  return all.includes(-1) ? -1 : all.includes(1) || (!value.props && !value.items) ? 1 : 0;
}
export const isFresh = (value) => source(value) === 1;

/** Would this value tell the user that something failed, wherever it is shown? */
export function speaks(value, depth = 0) {
  if (depth > 3 || value.body || value.reply || isTrue(value) === false) return false;
  if (value.about === 'error' || ERROR_TEXT.test(textOf(value))) return true;
  for (const [key, part] of Object.entries(value.props || {})) {
    if (/^(?:ok|success|online|connected)$/i.test(key) && part.known && part.value === false) return true;
    if (isErrorName(key) && !isEmpty(part) && (part.known || part.truthy || part.about)) return true;
  }
  return parts(value).some((part) => speaks(part, depth + 1));
}
