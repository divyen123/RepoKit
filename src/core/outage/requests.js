import { cleanPath, FUNCTIONS, lastName } from '../impact/scan.js';
import { matchesRoute } from '../impact/trace.js';
import { nameOf } from '../repository/sourceAnalysis.js';
import { httpPackage, isLocalHost, knownHost } from './packages.js';
import { range } from './run.js';
import { functionAround, target } from './source.js';
import { errorBody, failure, known, reply, UNKNOWN } from './values.js';

// Finds the web requests in a project, where each one goes, and what it gives back when it fails.

const HOOK = /^use(?:SWR\w*|Fetch|Request)$/;
const NOT_A_REQUEST = /^(?:create|extend|instance|isAxiosError|isCancel|all|spread|use|eject|getUri|toFormData)$/;
const LIKE_A_CLIENT = /^(?:get|post|put|patch|delete|request|fetch)$/;
/**
 * The ways a request can fail. `reply`: the route answers with an error. `soft`: it answers with status 200 and an
 * error inside. `silence`: no answer. `gateway`: the host shows its own error page because the server is down.
 */
const STATUS = { reply: 500, soft: 200, gateway: 502 };
const isFile = (path) => /\.\w{2,5}$/.test(path);
const isWhole = (text) => /^(?:https?:)?\/\//.test(text);
const withoutQuery = (text) => text.replace(/[?#].*$/s, '');

export function createRequests(project, { follow, onward, query, run }) {
  const { facts, index } = project, sources = new Map(), shared = new Map();
  const routes = index.units.filter((unit) => unit.route && !unit.test && unit.fullPath).map((unit) => {
    const [method, path] = unit.fullPath.split(' ');
    return { unit, method, segments: path.split('/').filter(Boolean) };
  });

  /** How a call reaches the network: through a library, a hook or a function of the project. Null when it does not. */
  function network(path, call, depth = 0) {
    const { target: stands } = call, last = stands.members.at(-1);
    if (call.made) return null;
    if (stands.global !== undefined) return (last || stands.global) === 'fetch' ? { throws: false } : /fetch$/.test(last || stands.global) ? { throws: true } : null;
    const pack = project.packageOf(path, stands), http = pack && httpPackage(pack.name);
    if (http) return NOT_A_REQUEST.test(last) ? null : { ...http, client: pack };
    const own = project.resolve(path, stands);
    if (own) return sourcesIn(own, depth + 1).length ? { own } : null;
    if (HOOK.test(last || stands.name || '') && call.address) return { hook: true };
    return LIKE_A_CLIENT.test(last) && !pack && cleanPath(call.address?.text) ? { unclear: true } : null;
  }

  /** `fetcher` in `useSWR('/orders', fetcher)`. */
  const isFetcher = ({ path, ref }) => HOOK.test(lastName(project.open(path).refs[ref]?.parent.callee) || '');

  /** Do callers give a function the rest of an address, such as `/orders`? They can also hand on what they were given. */
  function isGivenPaths(path, fn, seen = new Set()) {
    if (seen.has(`${path}#${fn}`)) return false;
    seen.add(`${path}#${fn}`);
    return project.usesOf(path, fn).some((use) => {
      const { calls, functions } = facts.get(use.path), call = calls.get(isFetcher(use) ? project.open(use.path).refs[use.ref].parent.index : use.call), text = call?.address?.text || '';
      if (!call || text.replaceAll(':x', '')) return text.startsWith('/');
      for (let at = call.fn; at >= 0; at = functions[at].owner) if (isGivenPaths(use.path, at, seen)) return true;
      return false;
    });
  }

  /** The requests in a function of the project whose address is given to it, as in `apiRequest(path)`. */
  function sourcesIn({ path, fn }, depth) {
    const key = `${path}#${fn}`;
    if (sources.has(key) || depth > 5) return sources.get(key) || [];
    sources.set(key, []);
    const { functions, calls } = facts.get(path);
    const isInside = (at) => at === fn || (at >= 0 && isInside(functions[at].owner));
    const found = [...calls.values()].filter((call) => {
      if (!isInside(call.fn)) return false;
      const { address, args } = call, isOpen = !address?.text || address.text.includes(':x') || address.base;
      const how = isOpen && network(path, call, depth);
      if (!how) return false;
      // `/orders/${id}` is a whole address, and so is `/orders${query}`. But `/api${path}` waits for the rest from outside,
      // and so does `client.get(path)`.
      const { routes: whole, text } = goesTo(path, call, how), isBare = !address?.text.replaceAll(':x', '');
      if (whole.length && !(/[^/]:x$/.test(withoutQuery(text)) && (isBare || isGivenPaths(path, fn)))) return false;
      return how.throws !== undefined || args.some((arg) => arg?.param !== undefined) || Boolean(address?.text.includes(':x'));
    });
    sources.set(key, found);
    return found;
  }

  /** An address as it is written. `from` is where its first gap can be: the unknown start of `${BASE}/orders` is not one. */
  function written(path, address, depth = 0) {
    if (!address) return { text: ':x', from: 0, isOpen: true };
    const { base } = address, text = address.text.replace(/:\{(.+?)\}/g, (_, names) => {
      const [name, ...members] = names.split('.'), other = depth < 5 && project.imported(path, { import: name, members }, 'texts');
      return (other && written(other.path, other.found, depth + 1).text) || ':x';
    });
    const found = base?.import && depth < 5 && project.imported(path, base, 'texts');
    if (!found) return { text, env: base?.env, isOpen: Boolean(base), from: base || /^:x[:/]/.test(text) ? 2 : 0 };
    const start = written(found.path, found.found, depth + 1);
    return { ...start, text: start.text + text.replace(/^:x/, ''), from: start.text.length };
  }

  /** Adds what comes after the start of an address, as a client does with its base. */
  function join(start, own) {
    if (isWhole(own.text)) return own;
    const text = `${start.text.replace(/\/$/, '')}${/^[/:?]/.test(own.text) || !own.text ? '' : '/'}${own.text}`;
    return { ...own, text, from: text.length - own.text.length + own.from, env: start.env || own.env, isOpen: start.isOpen };
  }

  const gapIn = ({ text, from }) => withoutQuery(text).indexOf(':x', from);

  /** What a caller gives goes into the gap that a helper leaves: `/orders` into `/api:x`, or `5` into `/orders/:x/notes`. */
  function fill(start, own) {
    // A helper that always posts does so whatever its caller looks like.
    const at = gapIn(start), method = start.method && start.method !== 'GET' ? start.method : own.method || start.method;
    if (at < 0) return { ...start, method };
    const filled = join({ ...start, text: start.text.slice(0, at) }, own);
    return { ...filled, method, text: isWhole(own.text) ? own.text : filled.text + withoutQuery(start.text).slice(at + 2) };
  }

  /** The whole address: its own text after the start that its client or helper adds. */
  function addressOf(path, call, how, depth = 0) {
    const own = { ...written(path, call.address), method: call.method }, { client } = how, made = client?.made;
    const base = made && facts.get(made.path).calls.get(made.call).base;
    // A client without a base can still get one somewhere else, as in `axios.defaults.baseURL = '/api'`.
    if (client) return base ? join(written(made.path, base), own) : { ...own, isOpen: own.isOpen || how.throws };
    const helper = how.own || (how.hook && fetcherOf(path, project.open(path).calls[call.i]));
    if (!helper || depth > 5) return own;
    const starts = sourcesIn(helper, 0).map((inner) => addressOf(helper.path, inner, network(helper.path, inner), depth + 1));
    const start = starts.find((s) => gapIn(s) >= 0) || starts[0];
    return start ? fill(start, own) : own;
  }

  function routesFor({ path, isOpen }, method) {
    const exact = index.routesFor({ path, method });
    if (exact.length || !method) return exact.length ? exact : isOpen ? endingWith(path, null) : [];
    const other = index.routesFor({ path, method: null });
    return other.length || !isOpen ? other : endingWith(path, method);
  }

  /** The start of an address is often a setting, so \`/orders\` can be the route \`/api/orders\`. */
  function endingWith(path, method) {
    const parts = path.split('/').filter(Boolean);
    const found = routes.filter(({ segments, method: verb }) => {
      const start = segments.length - parts.length;
      return start > 0 && segments[start] === parts[0] && !segments.slice(0, start).some((s) => /^[:*{]/.test(s))
        && matchesRoute({ path, method }, { method: verb, path: `/${segments.slice(start).join('/')}` });
    });
    const shortest = Math.min(...found.map(({ segments }) => segments.length));
    return found.filter(({ segments }) => segments.length === shortest).map(({ unit }) => unit);
  }

  function goesTo(path, call, how) {
    const { text, env, isOpen, method } = addressOf(path, call, how), host = text.match(/^(?:https?:)?\/\/([^/?#:]+)/)?.[1] || '';
    const address = { path: cleanPath(host || /^[/:]/.test(text) ? text : `/${text}`) || (host ? '/' : ''), isOpen: isOpen || Boolean(env) || text.startsWith(':x') };
    const isKnown = Boolean(host) && (Boolean(knownHost(host)) || !address.path);
    return { text, env, host, method, address, routes: address.path && !isKnown ? routesFor(address, method) : [] };
  }

  /** The request inside a shared helper. Its callers are on the map instead, each with the whole address. */
  function isInner(path, call) {
    const { functions } = facts.get(path);
    for (let fn = call.fn; fn >= 0; fn = functions[fn].owner) {
      if (sourcesIn({ path, fn }, 0).includes(call) && project.usesOf(path, fn).some((use) => use.call !== undefined || isFetcher(use))) return true;
    }
    return false;
  }

  /** Reads one call. Null when it is not a request, or when nothing says where it goes. */
  function read(path, call) {
    const how = network(path, call);
    if (!how) return null;
    const { text, env, host, method, address, routes: found } = goesTo(path, call, how);
    const label = `${method || 'Request'} ${address.path || text}`;
    if (isInner(path, call)) return null;
    if (found.length) return { how, label, routes: found };
    if (how.unclear) return null;
    if (host && !isLocalHost(host) && !host.includes(':x')) return { how, label, routes: [], service: knownHost(host) || host };
    if (env && !text.replace(/:x/g, '')) return { how, label: env, routes: [], service: env };
    if (env) return { how, label, routes: [], service: env };
    return address.path && !isFile(address.path) && !text.startsWith(':x') ? { how, label, routes: [] } : null;
  }

  /** What a request gives when it fails in one way, and where a shared helper already dealt with it. */
  function answers(path, call, how, mode) {
    const node = project.open(path).calls[call.i], note = { why: 'unchecked', ...range(path, node) };
    if (how.own || how.hook) {
      const own = how.own || fetcherOf(path, node);
      return own ? throughOwn(own, mode) : { ends: [], results: [{ result: { value: { promise: { fails: failure(STATUS[mode], errorBody()) } } }, note }] };
    }
    const body = mode === 'gateway' ? null : errorBody(), gives = (value) => ({ ends: [], results: [{ result: { value: { promise: { gives: value } } }, note }] });
    if (how.throws === false && mode !== 'silence') return gives(reply(STATUS[mode], body));
    if (how.throws && mode === 'soft') return gives(how.client?.name === 'axios' ? { props: { data: body, status: known(200) }, rest: UNKNOWN } : how.client?.name === 'ky' ? reply(200, body) : body);
    const error = failure(mode === 'silence' ? 0 : STATUS[mode], body || { truthy: true });
    if (how.unclear) return { ends: [], results: [{ result: { value: { promise: { fails: error } } }, note }, ...gives(body || UNKNOWN).results] };
    return (how.client?.name === 'axios' && intercepted(error)) || { ends: [], results: [{ result: { value: { promise: { fails: error } } }, note }] };
  }

  /** `useSWR(address, fetcher)`, where the fetcher can also be set once for the whole app. */
  function fetcherOf(path, node) {
    const isFunction = (value) => FUNCTIONS.has(value?.type);
    const given = node.arguments[1];
    if (isFunction(given)) return { path, fn: given.index };
    if (given && given.type !== 'ObjectExpression') return project.resolve(path, target(given));
    for (const file of facts.keys()) {
      if (!project.contentOf(file).includes('SWRConfig')) continue;
      const { refs, functions } = project.open(file), isFetcher = ({ parent }) => parent.type === 'ObjectProperty' && nameOf(parent.key) === 'fetcher';
      const written = functions.find(isFetcher), ref = refs.find(isFetcher);
      if (written || ref) return written ? { path: file, fn: written.index } : project.resolve(file, target(ref));
    }
    return null;
  }

  function throughOwn(own, mode) {
    const key = `${own.path}#${own.fn}|${mode}`;
    if (shared.has(key)) return shared.get(key);
    const all = { ends: [], results: [] };
    shared.set(key, all);
    for (const inner of sourcesIn(own, 0)) {
      const { ends, results } = answers(own.path, inner, network(own.path, inner), mode), collect = [];
      all.ends.push(...ends);
      for (const { result, note } of results) all.ends.push(...follow(own.path, project.open(own.path).calls[inner.i], result, note, { path: own.path, fn: own.fn, collect }));
      all.results.push(...collect);
    }
    return all;
  }

  /** `axios.interceptors.response.use(ok, failed)` sees every failure first. */
  function intercepted(error) {
    for (const path of facts.keys()) {
      if (!/interceptors\s*\.response/.test(project.contentOf(path))) continue;
      for (const call of project.open(path).calls) {
        if (lastName(call.callee) !== 'use' || lastName(call.callee.object) !== 'response' || !call.arguments[1]) continue;
        const out = run({ path, given: call.arguments[1], params: [error], note: { why: 'empty', ...range(path, call.arguments[1]) } });
        const told = out.ends.filter((end) => end.verdict === 'shows');
        if (told.length) return { ends: told, results: [] };
        const [leave] = out.leaves;
        if (leave && !leave.floating) return { ends: [], results: [{ result: { value: { promise: leave.thrown ? { fails: leave.thrown } : leave.value.promise || { gives: leave.value } } }, note: out.note }] };
      }
    }
    return null;
  }

  /** Where the user ends up when this request fails in one way. */
  function endsOf(path, call, how, mode) {
    const node = project.open(path).calls[call.i], at = { path, fn: call.fn }, { ends, results } = answers(path, call, how, mode);
    const found = [...ends.map((end) => ({ ...end, at })), ...results.map(({ result, note }) => (how.hook ? query : follow)(path, node, result, note))].flat();
    if (how.unclear && new Set(found.map((end) => end.verdict)).size > 1) return [{ verdict: 'unsure', why: 'client', name: lastName(node.callee.object) || '', ...range(path, node), at }];
    return found;
  }

  /** Where a failed call to a database or a service ends. */
  function endsOfPart(path, call, part) {
    const node = project.open(path).calls[call.i], error = failure(), note = { why: part.hands ? 'ignored' : 'unchecked', ...range(path, node) };
    const callback = node.arguments?.at(-1), fn = functionAround(node), at = { path, fn: call.fn };
    if (part.kind === 'database' && FUNCTIONS.has(callback?.type) && callback.params.length && !/transaction|begin|batch|^on/i.test(lastName(node.callee))) {
      const out = run({ path, given: callback, params: [error], note: { why: 'empty', ...range(path, callback) } });
      return [...onward({ path, fn, node, at }, { ...out, leaves: [] }, null, 0),
        ...out.leaves.map((leave) => ({ answer: leave.thrown ? 'crash' : 'hang', ...out.note, why: leave.thrown ? 'callback' : out.note.why, at }))];
    }
    if (part.sync) return follow(path, node, { thrown: error }, note);
    const promise = part.hands ? { gives: { props: { data: known(null, 'gap'), error, count: known(null, 'gap') }, rest: UNKNOWN } } : { fails: error };
    return follow(path, node, { value: { promise } }, note);
  }

  return { read, endsOf, endsOfPart, routes };
}
