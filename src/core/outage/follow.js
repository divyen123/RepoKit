import { isCall, lastName } from '../impact/scan.js';
import { literal, nameOf } from '../repository/sourceAnalysis.js';
import { createRunner, promised, range } from './run.js';
import { find, functionAround, SAME, target, whole } from './source.js';
import { failure, isFresh, NOTHING, queryResult, speaks, UNKNOWN } from './values.js';

// Carries a failure from one function to the next: through callers, callbacks, hooks and props, until the user is
// told, a route answers, or nobody handles it.

const QUERY = /^(?:use(?:Suspense)?(?:Infinite)?Query|useSWR\w*|useMutation|create(?:Infinite)?Query|createMutation|useAsync\w*|useRequest|useFetch)$/;
const DETACHED = /^(?:use(?:Layout|Insertion)?Effect|set(?:Timeout|Interval|Immediate)|request(?:AnimationFrame|IdleCallback)|queueMicrotask|startTransition|add(?:Event)?Listener|on|once|subscribe|forEach|nextTick|schedule|Promise)$/;
const PAGE_LOADERS = /^(?:loader|action|clientLoader|clientAction|load|getServerSideProps|getStaticProps|getInitialProps)$/;
const MOST_STEPS = 60;

const isChain = (node) => isCall(node) && /^(?:then|finally)$/.test(lastName(node.callee));
const errorIn = (result) => result.thrown || result.value?.promise?.fails;
const valueIn = (result) => result.value?.promise?.gives || result.value || NOTHING;
const property = (object, key) => object?.type === 'ObjectExpression' ? object.properties.find((p) => p.type !== 'SpreadElement' && nameOf(p.key) === key) : null;
const propertyValue = (object, key) => { const found = property(object, key); return found?.type === 'ObjectMethod' ? found : found?.value; };

/** The name a function is known by: its own, or that of the variable or property that holds it. */
function functionName(fn) {
  let node = fn;
  while (node.parent?.type === 'CallExpression' && SAME.test(lastName(node.parent.callee) || '')) node = node.parent;
  return nameOf(fn.id || fn.key) || nameOf(node.parent?.id || node.parent?.key) || (node.parent?.type === 'ExportDefaultDeclaration' ? 'default' : '');
}

/** Two failures that look the same go the same way from here on. */
function sign(value, depth = 0) {
  if (!value || depth > 4) return '';
  if (value.known) return `=${value.value}${value.about || ''}`;
  return [value.about, value.truthy, value.reply, value.body, value.made, value.promise && `p(${sign(value.promise.fails, depth + 1)}|${sign(value.promise.gives, depth + 1)})`,
    ...Object.entries(value.props || {}).map(([key, part]) => `${key}:${sign(part, depth + 1)}`), ...(value.items || []).map((item) => sign(item, depth + 1)), value.each && `*${sign(value.each, depth + 1)}`].join(',');
}

export function createFollower(project) {
  const run = createRunner(project), { facts, open } = project;
  const passed = new Map();

  /** Runs the code around a failed call, and then whatever that code reports to. `back` is the call to return to. */
  function follow(path, node, result, given, back = null, depth = 0) {
    const fn = functionAround(node), at = { path, fn: fn?.index ?? -1 };
    // A hook hands its error on, so the place to read it is where the hook is used.
    const note = given.why === 'query' && result.value && speaks(result.value) ? { ...given, name: lastName(node.callee), ...range(path, node) } : given;
    if (depth > MOST_STEPS) return [{ verdict: 'unsure', why: 'long', ...range(path, node), at }];
    const out = run({ path, fn, node, result, note });
    return out.hit ? onward({ path, fn, node, at, last: note.last }, out, back, depth + 1) : [{ verdict: 'unsure', why: 'long', ...range(path, node), at }];
  }

  function onward(site, out, back, depth) {
    const { path, fn, at } = site, ends = out.ends.flatMap((end) => fromHook(end, back, depth) || { ...end, at });
    for (const send of out.sends) ends.push(...(send.node ? follow(path, send.node, send.result, out.note, back, depth) : report(site, send, depth)));
    // After `setError(…); throw error;` the user knows, so it does not matter who drops the error later.
    const isTold = ends.some((end) => end.verdict === 'shows'), add = (more) => ends.push(...(isTold ? more.filter((end) => end.verdict !== 'hides') : more));
    for (const leave of out.leaves) {
      if (leave.floating) {
        // For `load();` the place to look at is the failing line inside `load`.
        const { node, error } = leave.floating, isInside = site.last && node.start <= site.node.start && node.end >= site.node.end;
        add(nobody({ ...site, node }, { thrown: error }, out.note, isInside ? { why: 'uncaught', ...site.last } : { why: isChain(node.expression) ? 'uncaught' : 'floating' }));
      }
      else add(fn ? leaveFunction(site, leave, out, back, depth) : nobody(site, leave, out.note));
    }
    return ends;
  }

  /** An error that a hook of the project keeps, as `useOrders` does with `setError(…)`. Each screen has to read it there. */
  function fromHook({ state, value, path, line, to }, back, depth) {
    const fn = state && functionAround(state), name = fn ? functionName(fn) : '';
    if (!/^use[A-Z]/.test(name) || depth > MOST_STEPS) return null;
    const out = run({ path, given: fn, params: [], kept: { binding: find(state.name, state), value }, note: { why: 'query', name, path, line, to } });
    const ends = onward({ path, fn, node: fn, at: { path, fn: fn.index } }, out, back, depth + 1);
    return ends.length || (back?.path === path && back.fn === fn.index) ? ends : null;
  }

  function leaveFunction(site, leave, out, back, depth) {
    const { path, fn, node, at } = site, result = fn.async ? { value: promised(leave) } : leave;
    const route = project.fileRoute(path, fn.index) ? { units: [project.fileRoute(path, fn.index)], isHandler: true } : project.routesAt(path, fn);
    if (route) return atRoute(route, site, result, out);
    if (back?.path === path && back.fn === fn.index) {
      if (back.collect) { back.collect.push({ result, note: out.note }); return []; }
      return follow(back.to.path, back.to.node, result, out.note, back.to.back, depth);
    }
    const key = back ? null : `${path}#${fn.index}@${node?.start}|${sign(result.thrown)}|${sign(result.value)}|${out.note.path}:${out.note.line}${out.note.why}`;
    if (passed.has(key)) return passed.get(key);
    if (key) passed.set(key, []); // A function that calls itself adds nothing new.
    const ends = (destinations(site, result, out, back, depth) || []).map((end) => (end.at ? end : { ...end, at }));
    if (key) passed.set(key, ends);
    return ends;
  }

  /** Everywhere the result of a function goes. */
  function destinations(site, result, out, back, depth) {
    const { path, fn, node } = site, note = errorIn(result) && node ? { ...out.note, last: range(path, node) } : out.note, name = functionName(fn);
    const direct = handed(path, fn, site, result, out, back, depth);
    if (direct) return direct;
    const ends = [];
    let isUsed = false;
    for (const use of project.usesOf(path, fn.index)) {
      if (use.element !== undefined) continue;
      const file = open(use.path), place = use.call === undefined ? file.refs[use.ref] : file.calls[use.call];
      if (use.path === path && place.start >= fn.start && place.end <= fn.end) continue;
      const found = use.call === undefined ? handed(use.path, place, site, result, out, back, depth) : follow(use.path, place, result, note, back, depth);
      if (found) { isUsed = true; ends.push(...found); }
    }
    if (isUsed) return ends;
    const isPage = PAGE_LOADERS.test(name);
    if (!isPage && !(/^[A-Z]|^default$/.test(name) && project.index.scanned.get(path)?.screen)) return [];
    if (errorIn(result)) return isPage ? [{ verdict: 'shows', why: 'boundary', ...range(path, site.node) }] : crash(site);
    return isPage && speaks(valueIn(result)) ? [{ verdict: 'shows', why: 'message', ...note }] : nobody(site, result, note);
  }

  /** A failure that nothing handles, or one whose handler told nobody. */
  function nobody({ path, node, at }, result, note, where) {
    if (!errorIn(result)) return note ? [{ verdict: 'hides', ...note, at }] : [];
    const caught = globalHandler('unhandledrejection');
    if (caught) return [{ ...caught, at }];
    return [{ ...range(path, node), why: 'uncaught', ...where, ...(project.isTool(path) ? { verdict: 'shows', why: 'crash' } : { verdict: 'hides' }), at }];
  }

  /** An error while a page is being drawn. */
  function crash({ path, node, at }) {
    const boundary = project.boundaryFor(path);
    return [boundary ? { verdict: 'shows', why: boundary.builtIn ? 'errorPage' : 'boundary', ...boundary, at } : { verdict: 'hides', why: 'blank', ...range(path, node), at }];
  }

  /** Does a handler tell the user? It can be written in place or named, as in `onError: showError`. */
  function toldBy(path, handler, values) {
    if (!handler) return null;
    const out = run({ path, given: handler, params: values, note: { why: 'empty', ...range(path, handler) } });
    return out.ends.find((end) => end.verdict === 'shows') || null;
  }

  const handlers = new Map();
  /** A handler for the whole app: `unhandledrejection`, or `onError` of a `QueryCache`. */
  function globalHandler(kind) {
    if (handlers.has(kind)) return handlers.get(kind);
    let told = null;
    for (const path of facts.keys()) {
      if (told || !project.contentOf(path).includes(kind)) continue;
      for (const call of open(path).calls) {
        const [first, second] = call.arguments || [], name = lastName(call.callee);
        if (kind === 'unhandledrejection' && literal(first) === kind) told ||= toldBy(path, second, [{ about: 'error', props: { reason: failure() }, rest: UNKNOWN }]);
        if (name === kind) told ||= toldBy(path, propertyValue(first, 'onError'), [failure()]);
      }
    }
    handlers.set(kind, told);
    return told;
  }

  /** What the browser gets when a route's own code ends this way. */
  function atRoute({ units, isHandler }, { path, fn, node, at }, result, { note, status }) {
    const failed = errorIn(result), answers = /^(?:res|resp|response)$/.test(nameOf(fn.params[1]) || '');
    const end = (how, where) => units.map((route) => ({ route, how, status: status?.known ? status.value : null, ...where, at }));
    if (failed) {
      // Express 4 does not wait for async handlers, so nothing catches their errors and the server stops.
      const stops = answers && result.value && project.versionOf('express', path) === 4 && !SAME.test(lastName(fn.parent.callee) || '') && ![...facts.keys()].some((p) => /['"]express-async-errors['"]/.test(project.contentOf(p)));
      return end(stops ? 'crash' : 'reply', { ...range(path, node), why: stops ? 'express' : 'uncaught' });
    }
    if (!isHandler) return [];
    const value = valueIn(result), code = value.sending?.value ?? status?.value;
    if (answers) return end('hang', note);
    if (code >= 400) return end('reply', note);
    return end(value.known && value.value === undefined ? 'hang' : speaks(value) ? 'soft' : 'hidden', { ...note, isFresh: isFresh(value) });
  }

  /** A function that is given to something else: to a call, to JSX or in an options object. Null when it is only stored. */
  function handed(path, start, site, result, out, back, depth) {
    const node = whole(start), { parent, slot } = node;
    const route = start === site.fn ? null : project.routesAt(path, start);
    if (route) return atRoute(route, site, result, out);
    if (slot === 'callee') return follow(path, parent, result, out.note, back, depth);
    if (slot === 'arguments' && isCall(parent)) return inCall(path, node, parent, site, result, out, back, depth);
    if (parent?.type === 'JSXExpressionContainer') return parent.parent.type === 'JSXAttribute' ? inProp(path, parent.parent, site, result, out, depth) : null;
    const member = node.type === 'ObjectMethod' ? node : slot === 'value' && parent.type === 'ObjectProperty' ? parent : null;
    return member ? inOptions(path, member, site, result, out, back, depth) : null;
  }

  function inCall(path, node, call, site, result, out, back, depth) {
    const name = lastName(call.callee) || '', { note } = out;
    if (SAME.test(name)) return handed(path, call, site, result, out, back, depth);
    if (/^(?:then|catch|finally)$/.test(name)) return follow(path, call, { value: promised(result) }, note, back, depth);
    if (/^(?:map|flatMap)$/.test(name) || (name === 'from' && nameOf(call.callee.object) === 'Array')) return follow(path, call, { value: { each: result.value || promised(result) } }, note, back, depth);
    const own = project.resolve(path, target(call.callee));
    if (own) return inParameter(own, call.arguments.indexOf(node), null, { path, node: call, back }, site, result, out, depth) || [{ verdict: 'unsure', why: 'handed', name, ...range(path, call) }];
    if (QUERY.test(name)) return query(path, call, result, note, back, depth);
    if (name === 'createAsyncThunk') return thunk(path, call, site, result, note);
    let outer = call.parent;
    while (outer?.type === 'AwaitExpression' || outer?.type === 'UnaryExpression') outer = outer.parent;
    if (DETACHED.test(name) || outer?.type === 'ExpressionStatement' && call.parent.type !== 'AwaitExpression') return nobody(site, result, note);
    // Something like `db.transaction(async (tx) => …)` or `retry(() => …)` passes a failure on to whoever waits for it.
    return follow(path, call, { value: promised(result) }, note, back, depth);
  }

  /** The failure comes out wherever a function of the project calls its parameter. */
  function inParameter(to, position, member, from, site, result, out, depth) {
    const { calls, refs } = facts.get(to.path), file = open(to.path), back = from && { path: to.path, fn: to.fn, to: from };
    const isMine = ({ target: t }) => t.param === to.fn && t.position === position && (member ? t.members.length === 1 && t.members[0] === member : !t.members.length);
    const found = [...[...calls.values()].filter(isMine).map(({ i }) => follow(to.path, file.calls[i], result, out.note, back, depth)),
      ...refs.filter(isMine).map(({ i }) => handed(to.path, file.refs[i], site, result, out, back, depth))].filter(Boolean);
    return found.length ? found.flat() : null;
  }

  function inProp(path, attribute, site, result, out, depth) {
    const name = attribute.name.name, own = project.resolve(path, target(attribute.parent.name));
    const found = own && typeof name === 'string' && inParameter(own, 0, name, null, site, result, out, depth);
    if (found) return found;
    return /^(?:action|formAction)$/.test(name) && errorIn(result) ? crash(site) : nobody(site, result, out.note);
  }

  function inOptions(path, member, site, result, out, back, depth) {
    const key = nameOf(member.key) || '', object = whole(member.parent), call = object.slot === 'arguments' && isCall(object.parent) ? object.parent : null;
    if (/^(?:loader|action)$/.test(key) && errorIn(result)) return [{ verdict: 'shows', why: 'errorPage', ...range(path, site.node) }];
    if (!call) return null;
    const name = lastName(call.callee) || '', own = project.resolve(path, target(call.callee));
    if (own) return inParameter(own, call.arguments.indexOf(object), key, { path, node: call, back }, site, result, out, depth);
    if (QUERY.test(name) && /Fn$|^(?:fetcher|query)$/.test(key)) return query(path, call, result, out.note, back, depth);
    if (/^(?:fetch|ensure)(?:Infinite)?Query/.test(name)) return follow(path, call, { value: promised(result) }, out.note, back, depth);
    return /^on[A-Z]/.test(key) ? nobody(site, result, out.note) : null;
  }

  /** The hook that made a request knows about the failure. Does the screen look at it? */
  function query(path, call, result, note, back, depth) {
    const name = lastName(call.callee), error = errorIn(result), at = { path, fn: functionAround(call)?.index ?? -1 };
    const options = call.arguments.filter((a) => a.type === 'ObjectExpression').at(-1), isMutation = /mutation/i.test(name);
    const told = error && toldBy(path, propertyValue(options, 'onError'), [error]);
    if (told) return [{ ...told, at }];
    if (error && (/Suspense/.test(name) || propertyValue(options, 'throwOnError')?.value === true)) return crash({ path, node: call, at });
    const ends = follow(path, call, { value: queryResult(error ? { error } : { data: valueIn(result) }) }, error ? { why: 'query' } : note, back, depth);
    if (!error || ends.some((end) => end.verdict !== 'hides')) return ends;
    const everywhere = globalHandler(isMutation ? 'MutationCache' : 'QueryCache');
    if (everywhere) return [{ ...everywhere, at }];
    const uses = isMutation ? mutations(path, call, error, depth) : [];
    return uses.length ? uses : ends;
  }

  /** `mutateAsync()` throws, and `mutate(values, { onError })` can have its own handler. */
  function mutations(path, call, error, depth) {
    const made = `${path}:${call.index}`, ends = [];
    for (const [file, { calls }] of facts) for (const { i, fn, target: stands } of calls.values()) {
      const name = stands.members.at(-1);
      if (!/^(?:mutate|mutateAsync|trigger)$/.test(name) && !/^(?:mutate|mutateAsync|trigger)$/.test(stands.name || '')) continue;
      if (project.origin(file, stands) !== made) continue;
      const node = open(file).calls[i], at = { path: file, fn };
      const told = toldBy(file, propertyValue(node.arguments[1], 'onError'), [error]);
      if (told) ends.push({ ...told, at });
      else if (name === 'mutateAsync' || stands.name === 'mutateAsync') ends.push(...follow(file, node, { value: { promise: { fails: error } } }, { why: 'empty', ...range(file, node) }, null, depth));
    }
    return ends;
  }

  /** Redux Toolkit turns a failure into a `rejected` action, which a reducer can store. */
  function thunk(path, call, site, result, note) {
    const name = nameOf(call.parent.id), error = errorIn(result);
    if (!error) return nobody(site, result, note);
    for (const file of facts.keys()) {
      if (!name || !project.contentOf(file).includes(`${name}.rejected`)) continue;
      const ref = open(file).refs.find((node) => project.textAt(file, node) === `${name}.rejected`);
      const told = ref && toldBy(file, ref.parent.arguments?.[1], [UNKNOWN, { props: { error, payload: error }, rest: UNKNOWN }]);
      if (told) return [{ ...told }];
    }
    return [{ verdict: 'unsure', why: 'handed', name: name || 'createAsyncThunk', ...range(path, call) }];
  }

  /** An error given to a callback, such as `onError(err)`. Whoever passed that callback gets it. */
  function report({ path, at }, { param, values, name, ...where }, depth) {
    const lost = [{ verdict: 'unsure', why: 'handed', name, ...where, at }], places = [];
    if (param.members.length > 1 || param.param === undefined || depth > MOST_STEPS) return lost;
    for (const use of project.usesOf(path, param.param)) {
      const file = open(use.path), [member] = param.members;
      if (use.element !== undefined && member) places.push([use.path, file.elements[use.element].attributes.find((a) => a.name?.name === member)?.value?.expression]);
      const argument = use.call !== undefined && file.calls[use.call].arguments?.[param.position];
      if (argument) places.push([use.path, member ? propertyValue(argument, member) : argument]);
    }
    const ends = places.filter(([, node]) => node).flatMap(([file, node]) => {
      const fn = functionAround(node), out = run({ path: file, given: node, params: values, note: { why: 'empty', ...range(file, node) } });
      const next = { path: file, fn, node, at: { path: file, fn: fn?.index ?? -1 } };
      return [...out.ends.map((end) => ({ ...end, at: next.at })), ...out.sends.flatMap((send) => (send.node ? [] : report(next, send, depth + 1))), ...out.leaves.flatMap((leave) => nobody(next, leave, out.note))];
    });
    return ends.length ? ends : lost;
  }

  return { follow, onward, query, run };
}
