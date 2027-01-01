// Every request RepoKit makes, for as long as the page is open. It records what kind of thing was sent and
// where, never the content: no prompt text, secret, password or address of a database.
const MAX_ENTRIES = 200;
const PROVIDERS = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google' };
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// `sends` marks requests that carry something the user typed or loaded.
const ROUTES = [
  ['GET', /^\/api\/health$/, 'Checked whether the RepoKit server is running'],
  ['GET', /^\/api\/auth\/me$/, 'Asked who is signed in'],
  ['POST', /^\/api\/auth\/login$/, 'Sent your email and password to sign in', true],
  ['POST', /^\/api\/auth\/signup$/, 'Sent your name, email and password to sign up', true],
  ['POST', /^\/api\/auth\/logout$/, 'Signed out'],
  ['GET', /^\/api\/projects$/, 'Loaded your list of projects'],
  ['POST', /^\/api\/projects$/, 'Sent the name of a new project', true],
  ['GET', /\/prompts$/, 'Loaded your saved prompts'],
  ['POST', /\/prompts$/, 'Sent 1 prompt to be saved', true],
  ['GET', /\/evals$/, 'Loaded your past eval runs'],
  ['GET', /\/llm\/keys$/, 'Loaded the names of your stored API keys'],
  ['PUT', /\/llm\/keys$/, 'Sent 1 API key to be encrypted and stored', true],
  ['DELETE', /\/llm\/keys\/[^/]+$/, 'Deleted a stored API key'],
  ['GET', /\/env$/, 'Loaded the key names in your vault'],
  ['PUT', /\/env\/[^/]+\/[^/]+$/, 'Sent 1 secret to be encrypted and stored', true],
  ['POST', /\/env\/[^/]+\/[^/]+\/reveal$/, 'Loaded 1 secret to show it'],
  ['POST', /\/env\/[^/]+\/[^/]+\/share$/, 'Asked for a one-time link to 1 secret'],
  ['GET', /\/tokens$/, 'Loaded the names of the command-line tokens'],
  ['POST', /\/tokens$/, 'Asked for a command-line token'],
  ['DELETE', /\/tokens\/[^/]+$/, 'Cancelled a command-line token'],
  ['GET', /\/audit$/, 'Loaded the vault’s audit log'],
  ['GET', /\/db\/connections$/, 'Loaded your saved database connections'],
  ['GET', /\/mongo\/connections$/, 'Loaded your saved MongoDB connection names'],
  ['POST', /\/mongo\/connections$/, 'Sent a MongoDB address for testing and encrypted storage', true, 'your database'],
  ['DELETE', /\/mongo\/connections\/[^/]+$/, 'Removed a MongoDB connection'],
  ['POST', /\/mongo\/connections\/[^/]+\/collections$/, 'Listed collections in', false, 'your database'],
  ['POST', /\/mongo\/connections\/[^/]+\/sample$/, 'Read a document sample from', true, 'your database'],
  ['POST', /\/mongo\/connections\/[^/]+\/query$/, 'Sent 1 read-only MongoDB query to', true, 'your database'],
  ['POST', /\/db\/connections$/, 'Sent 1 database address to be encrypted and stored', true],
  ['POST', /\/db\/connections\/[^/]+\/introspect$/, 'Read the table definitions of', false, 'your database'],
  ['POST', /\/db\/connections\/[^/]+\/query$/, 'Sent 1 SQL query to', true, 'your database'],
  ['PUT', /\/db\/connections\/[^/]+\/notes$/, 'Sent 1 column note to be saved', true],
  ['POST', /\/db\/diagrams$/, 'Sent your diagram layout to be saved', true],
];

/** What one request does, in plain words. `beyond` is where the server passes it on to. */
export function describeRequest(method, path, body) {
  const url = path.split('?')[0];
  if (method === 'POST' && /\/evals\/(run|sample)$/.test(url)) {
    const beyond = PROVIDERS[body?.provider] || 'a model provider';
    return { text: `${count(body?.cases?.length || 1, 'prompt')} sent to ${beyond}`, sends: true, beyond };
  }
  const route = ROUTES.find(([verb, pattern]) => verb === method && pattern.test(url));
  if (!route) return { text: `${method} request`, sends: body !== undefined, beyond: '' };
  const [, , text, sends = false, beyond = ''] = route;
  return { text: beyond ? `${text} ${beyond}` : text, sends, beyond };
}

/** An eval run answers repeated prompts from the server's cache, so those never reached the provider. */
function afterwards(entry, data) {
  const results = data?.run?.results;
  if (!Array.isArray(results) || !entry.beyond) return {};
  const cached = results.filter((result) => result.cached).length, sent = results.length - cached;
  if (!cached) return {};
  return { text: `${sent ? `${count(sent, 'prompt')} sent to ${entry.beyond}, ` : ''}${cached} answered from the server’s cache` };
}

export function createRequestLog(now = Date.now) {
  let entries = [], nextId = 1;
  const listeners = new Set();
  function update(next) { entries = next; for (const listener of listeners) listener(); }
  return {
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    read: () => entries,
    /** Records a request as it leaves, and returns a function to call when it ends. */
    start({ method, path, body, size = 0, host = '' }) {
      const entry = { id: nextId++, at: now(), size, host, status: 'waiting', ...describeRequest(method, path, body) };
      update([...entries, entry].slice(-MAX_ENTRIES));
      return (status, data) => update(entries.map((item) => (item.id === entry.id ? { ...item, status, ms: now() - entry.at, ...afterwards(entry, data) } : item)));
    },
  };
}

export const requestLog = createRequestLog();

/** Newest first, with repeats in a row, such as server checks, shown once. */
export function groupRequests(entries) {
  const groups = [];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && last.text === entry.text && last.status === entry.status && !entry.sends) Object.assign(last, entry, { times: last.times + 1 });
    else groups.push({ ...entry, times: 1 });
  }
  return groups.reverse();
}

/** Other sites the page has contacted, from the browser's own list of what it loaded. */
export function otherSites(urls, own) {
  const known = new Set(own.filter(Boolean).map((url) => new URL(url).host)), sites = new Map();
  for (const url of urls) {
    if (!/^(?:https?|wss?):/.test(url)) continue;
    const { host } = new URL(url);
    if (!known.has(host)) sites.set(host, (sites.get(host) || 0) + 1);
  }
  return [...sites].map(([host, times]) => ({ host, times }));
}
