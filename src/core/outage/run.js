import { FUNCTIONS, isCall, isMember, lastName, propertyName } from '../impact/scan.js';
import { nameOf } from '../repository/sourceAnalysis.js';
import { argumentsOf, calleeOf, find, lineOf, SAME, target } from './source.js';
import { compare, ERROR_TEXT, failure, GAP, get, isEmpty, isErrorName, isFresh, isTrue, known, matters, merge, NOTHING, speaks, textOf, UNKNOWN } from './values.js';

// Plays one function through from a failed call to its end, to see whether the user is told. Conditions that the
// failure decides, such as `!res.ok`, are followed the right way. For all others, both ways are tried.

const LOGS = /^(?:console|log|logger|pino|winston|[sS]entry|bugsnag|Bugsnag|rollbar|newrelic|posthog|analytics|mixpanel|debug)\b|\b(?:log|logger)\.\w+$|(?:^|\.)(?:capture|report|log|track)(?:Error|Exception|Event|Message|Failure)?$/;
const STATE = /^(?:set(?:[A-Z]\w*)?|dispatch|commit)$/;
const NOT_STATE = /^set(?:Timeout|Interval|Immediate|Headers?|Item|Attribute\w*|Cookie|Property|SystemTime|RequestHeader)$/;
const DISPLAYS = /toast|alert|notif|snack|swal|flash|banner|popup|^message\.(?:error|warn|info|open)|modal\.(?:error|warn|info)/i;
const GOES = /^(?:navigate|push|replace|redirect|assign|goto|visit)$/;
const OPENS = /^(?:show|display|render|open)[A-Z]/;
const PUTS_AWAY = /success|loading|dismiss|clear|close|hide|remove|reset/i;
const MESSAGES = /message|msg|status|notice|note|feedback|text|hint|info|result|output/i;
const POSITIVE = /online|connected|reachable|healthy/i;
const LOOKS = /^(?:className|class|style|disabled|key|ref|id|type|on[A-Z]\w*|aria-\w+|data-[\w-]+)$/;
const SERVER = /^(?:res|resp|reply|response|rep|ctx|c|context|h|NextResponse|Response|json)$/;
const SENDS = /^(?:send|json|jsonp|end|sendStatus|sendFile|render|redirect|text|html|body)$/;
const BAD = /^(?:internalServerError|serviceUnavailable|badGateway|gatewayTimeout|notFound|badRequest|unauthorized|forbidden|conflict)$/;
const READS = /^(?:json|text|blob|arrayBuffer|formData|bytes)$/;
const EFFECTS = /^use(?:Layout|Insertion)?Effect$/;
const MOST_STEPS = 20_000;

/** How a statement ended, when it did not simply finish: 'throw', 'return', 'break', or 'stop' when nothing after it matters. */
class End { constructor(type, value) { this.type = type; this.value = value; } }
const STOP = new End('stop');

const rootOf = (node) => { let at = node; while (at && at.type !== 'Identifier') at = at.object || at.callee || at.expression || null; return at?.name || ''; };
function dotted(node) {
  if (isMember(node)) return `${dotted(node.object)}.${propertyName(node) ?? ''}`;
  return isCall(node) ? dotted(node.callee) : node?.type === 'ThisExpression' ? 'this' : node?.name || '';
}
const isDropped = (node) => { let { parent } = node; while (['AwaitExpression', 'UnaryExpression', 'ChainExpression'].includes(parent?.type)) parent = parent.parent; return parent?.type === 'ExpressionStatement' || parent?.type === 'ArrowFunctionExpression'; };
export const range = (path, node) => ({ path, line: lineOf(node), to: node.loc?.end.line || lineOf(node) });
export const promised = ({ thrown, value }) => (thrown ? { promise: { fails: thrown } } : value.promise ? value : { promise: { gives: value } });

function literalValue(node) {
  if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(node?.type)) return known(node.value);
  if (node?.type === 'NullLiteral') return known(null);
  if (node?.type === 'JSXText') return known(node.value.trim());
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return known(node.quasis[0].value.cooked);
  if (node?.type === 'ArrayExpression' && !node.elements.length) return { items: [] };
  if (node?.type === 'ObjectExpression' && !node.properties.length) return { props: {} };
  return UNKNOWN;
}

export function createRunner(project) {
  const holds = (node, s) => node && !s.hit && node.start <= s.node.start && node.end >= s.node.end;
  const tell = (why, node, s, more) => { s.ends.push({ verdict: 'shows', why, ...range(s.path, node), ...more }); throw STOP; };
  /** Inside a branch that only runs because of the failure, plain messages count as telling the user. */
  function within(about, s, run) {
    const before = s.aware;
    if (about && before !== 'error') s.aware = about;
    try { return run(); } finally { s.aware = before; }
  }
  /** A plain value that is only there because of the failure, such as `{ ok: false }` from a catch block. */
  function mark(value, about) {
    if (!about || value.about || value.body) return value;
    if (value.known) return { ...value, about: 'gap', said: about === 'error' && Boolean(textOf(value).trim()) };
    return value.props ? { ...value, props: Object.fromEntries(Object.entries(value.props).map(([key, part]) => [key, part.known ? mark(part, about) : part])) } : value;
  }
  function giveBack(node, s) {
    const value = evaluate(node, s);
    if (s.hit && s.aware && node && /^(?:empty|logged)$/.test(s.note.why) && !value.promise) s.note = { ...s.note, why: 'replaced' };
    return new End('return', mark(value, s.aware));
  }

  function bind(pattern, value, s) {
    if (!pattern) return;
    if (pattern.type === 'Identifier') { const binding = find(pattern.name, pattern); if (binding) s.env.set(binding, value); }
    else if (pattern.type === 'AssignmentPattern') bind(pattern.left, value.known && value.value === undefined ? mark(evaluate(pattern.right, s), value.about) : value, s);
    else if (pattern.type === 'TSParameterProperty') bind(pattern.parameter, value, s);
    else if (pattern.type === 'RestElement') bind(pattern.argument, value.about === 'error' ? { about: 'error' } : UNKNOWN, s);
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((item, at) => bind(item, get(value, at), s));
    else if (pattern.type === 'ObjectPattern') for (const p of pattern.properties) bind(p.type === 'RestElement' ? p : p.value, p.type === 'RestElement' ? value : get(value, nameOf(p.key)), s);
  }

  function lookup(node, s) {
    const binding = find(node.name, node);
    if (!binding) return node.name === 'undefined' ? NOTHING : UNKNOWN;
    if (s.kept?.binding === binding) return s.kept.value;
    if (s.env.has(binding)) return s.env.get(binding);
    if (binding.keys.length || !binding.value) return UNKNOWN;
    if (FUNCTIONS.has(binding.value.type)) return { fn: binding.value, path: s.path };
    return binding.node?.parent.kind === 'const' ? literalValue(binding.value) : UNKNOWN;
  }

  /** Two ways a condition can go. When the failure does not decide it, the way that ends does not stop the other. */
  function either(first, second, s) {
    const outcomes = [first, second].map((way) => { try { return { value: way() }; } catch (end) { if (!(end instanceof End)) throw end; return { end }; } });
    const [a, b] = outcomes;
    if (a.end && b.end) { s.maybe.push(b.end); throw a.end; }
    if (a.end || b.end) { s.maybe.push(a.end || b.end); return (a.end ? b : a).value; }
    return merge(a.value, b.value);
  }

  function decide(node, s) {
    const value = evaluate(node.test, s);
    return s.hit ? { way: isTrue(value), about: value.about } : { way: Boolean(holds(node.consequent, s)) };
  }

  /** The items of a list or the arguments of a call. `...others` stands for its items when they are known. */
  const each = (nodes, s) => nodes.flatMap((node) => {
    if (node?.type !== 'SpreadElement') return node ? evaluate(node, s) : NOTHING;
    const list = evaluate(node.argument, s);
    return list.items || list.each || UNKNOWN;
  });

  const EVALUATE = {
    Identifier: lookup,
    TemplateLiteral(node, s) {
      const about = node.expressions.map((e) => evaluate(e, s).about).includes('error') ? 'error' : undefined;
      return { truthy: true, about, text: node.quasis.map((q) => q.value.raw).join(' ') };
    },
    TaggedTemplateExpression(node, s) { evaluate(node.tag, s); for (const e of node.quasi.expressions) evaluate(e, s); return UNKNOWN; },
    AwaitExpression: (node, s) => settled(evaluate(node.argument, s)),
    YieldExpression: (node, s) => settled(evaluate(node.argument, s)),
    MemberExpression: member,
    OptionalMemberExpression: member,
    UnaryExpression(node, s) {
      const value = evaluate(node.argument, s), truth = isTrue(value);
      if (node.operator !== '!') return node.operator !== 'void' ? UNKNOWN : value.promise?.fails ? value : NOTHING;
      return truth === null ? { about: value.about } : known(!truth, value.about);
    },
    BinaryExpression(node, s) {
      const a = evaluate(node.left, s), b = evaluate(node.right, s), name = lastName(node.right) || '';
      if (node.operator === '+') return { truthy: isTrue(a) || isTrue(b) || undefined, about: [a.about, b.about].includes('error') ? 'error' : undefined, text: textOf(a) + textOf(b) };
      if (node.operator === 'in') return b.props && a.known ? known(Object.hasOwn(b.props, a.value), 'error') : UNKNOWN;
      if (node.operator !== 'instanceof') return compare(node.operator, a, b);
      if (!a.about) return UNKNOWN;
      return name === 'Error' || name === a.made ? known(true, 'error') : a.raw && !/^(?:TypeError|Axios|HTTP)/i.test(name) ? known(false, 'error') : { about: 'error' };
    },
    LogicalExpression(node, s) {
      const left = evaluate(node.left, s), { operator } = node;
      if (!s.hit) return evaluate(node.right, s);
      const truth = isTrue(left), empty = left.known ? left.value === null || left.value === undefined : truth === null ? null : false;
      const goesOn = operator === '&&' ? truth : operator === '||' ? truth === null ? null : !truth : empty;
      const right = () => within(left.about, s, () => evaluate(node.right, s));
      return goesOn === null ? either(() => left, right, s) : goesOn ? right() : left;
    },
    ConditionalExpression(node, s) {
      const { way, about } = decide(node, s);
      const branch = (next) => () => within(about, s, () => mark(evaluate(next, s), about));
      return way === null ? either(branch(node.consequent), branch(node.alternate), s) : branch(way ? node.consequent : node.alternate)();
    },
    AssignmentExpression: assign,
    UpdateExpression(node, s) { if (node.argument.type === 'Identifier') bind(node.argument, UNKNOWN, s); return UNKNOWN; },
    ObjectExpression(node, s) {
      const props = {};
      let rest;
      for (const p of node.properties) {
        if (p.type === 'SpreadElement') { const more = evaluate(p.argument, s); if (more.props) Object.assign(props, more.props); rest = more.rest || (more.props ? rest : UNKNOWN); }
        else if (p.type === 'ObjectProperty') { const value = evaluate(p.value, s); if (p.computed) { evaluate(p.key, s); rest = UNKNOWN; } props[nameOf(p.key) ?? '?'] = value; }
      }
      return { props, rest };
    },
    ArrayExpression: (node, s) => ({ items: each(node.elements, s) }),
    SequenceExpression: (node, s) => node.expressions.map((e) => evaluate(e, s)).at(-1),
    JSXExpressionContainer: (node, s) => evaluate(node.expression, s),
    JSXElement: draw,
    JSXFragment: draw,
  };
  for (const type of ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression', 'ExpressionStatement']) EVALUATE[type] = (node, s) => evaluate(node.expression, s);

  function evaluate(node, s) {
    if (!node) return NOTHING;
    if (node === s.node) {
      s.hit = true;
      if (s.result.thrown) throw new End('throw', s.result.thrown);
      return s.result.value;
    }
    if (++s.steps > MOST_STEPS) { s.unsure ||= { verdict: 'unsure', why: 'long', ...range(s.path, node) }; throw STOP; }
    if (!s.hit && !holds(node, s)) return literalValue(node);
    if (FUNCTIONS.has(node.type)) return { fn: node, path: s.path };
    if (isCall(node)) return call(node, s);
    if (EVALUATE[node.type]) return EVALUATE[node.type](node, s);
    if (!s.hit) for (const child of Object.values(node).flat()) if (child?.type && child !== node.parent && holds(child, s)) { evaluate(child, s); return UNKNOWN; }
    return literalValue(node);
  }

  function settled(value) {
    if (value.promise?.fails) throw new End('throw', value.promise.fails);
    return value.promise ? value.promise.gives : value;
  }

  /** Reading a field of nothing throws, just as it does when the code runs. */
  function read(object, node) {
    if (!object.known || (object.value !== null && object.value !== undefined)) return true;
    if (node.type === 'MemberExpression') throw new End('throw', failure());
    return false;
  }

  function member(node, s) {
    const object = evaluate(node.object, s);
    const name = node.computed ? evaluate(node.property, s).value : nameOf(node.property);
    if (!s.hit) return UNKNOWN;
    return read(object, node) ? get(object, name) : known(undefined, object.about);
  }

  function assign(node, s) {
    const { left, right, operator } = node;
    if (holds(left, s)) evaluate(left, s);
    const value = evaluate(right, s);
    if (!s.hit) return value;
    if (!isMember(left)) { bind(left, operator === '=' ? mark(value, s.aware) : UNKNOWN, s); return value; }
    const key = propertyName(left) || '', server = SERVER.test(rootOf(left));
    if (server && /^status(?:Code)?$/.test(key)) s.status = value;
    else if (server && key === 'body') answer(s.status, [value], node, s);
    else if (key === 'current') escape(node, dotted(left), [value], s);
    else if (speaks(value) || (isErrorName(dotted(left)) && isTrue(value) !== false && !isEmpty(value))
      || (s.aware && textOf(value) && /^(?:textContent|innerText|innerHTML)$/.test(key))) tell('message', node, s);
    return value;
  }

  /** JSX that is only drawn because of the failure, or that is given the error, tells the user. */
  function draw(node, s) {
    if (s.hit && (s.aware === 'error' || (s.aware && ERROR_TEXT.test(project.textAt(s.path, node))))) tell('page', node, s);
    for (const attribute of node.openingElement?.attributes || []) {
      const value = evaluate(attribute.argument || attribute.value || null, s);
      if (s.hit && speaks(value) && attribute.value?.type === 'JSXExpressionContainer' && !LOOKS.test(nameOf(attribute.name) || attribute.name?.name || '')) tell('page', attribute, s);
    }
    for (const child of node.children) {
      const value = evaluate(child, s);
      if (s.hit && child.type === 'JSXExpressionContainer' && (value.said || speaks(value))) tell('page', child, s);
    }
    return { truthy: true, drawn: true };
  }

  /** An error given to something that cannot be followed. What happens to it is not known. */
  function escape(node, name, values, s) {
    if (!s.unsure && values.some((v) => v.about === 'error' && isTrue(v) !== false)) s.unsure = { verdict: 'unsure', why: 'handed', name, ...range(s.path, node) };
  }

  /** The server sends an answer, so nothing after it changes what the browser gets. */
  function answer(status, values, node, s) {
    const number = status?.known ? status.value : null;
    const failed = number ? number >= 400 : status ? Boolean(s.aware) : values.some((v) => v.raw || v.made);
    s.ends.push({ answer: failed ? 'reply' : values.some((v) => speaks(v)) ? 'soft' : 'hidden', status: number, isFresh: !s.aware && values.some(isFresh), note: s.note, ...range(s.path, node) });
    throw STOP;
  }

  function sends(node, callee, name, object, values, s) {
    const root = rootOf(callee);
    if (/^(?:error|abort)$/.test(dotted(callee)) && values[0]?.value >= 400) answer(values[0], [], node, s); // SvelteKit's `error(503)`
    if (!SERVER.test(root)) return;
    const made = node.type === 'NewExpression', [first, second] = values;
    if (BAD.test(name)) answer(known(500), values, node, s);
    if (name === 'sendStatus' || (name === 'throw' && root === 'ctx')) answer(first, [], node, s);
    if (!made && (!SENDS.test(name) || (READS.test(name) && !values.length))) return;
    // `Response.json(body, { status })` and Hono's `c.json(body, status)`.
    const option = /Response$|^(?:c|json)$/.test(root) && second ? (second.props ? get(second, 'status') : second) : null;
    const written = option || object?.sending || s.status;
    answer(written?.known && typeof written.value !== 'number' ? null : written, values, node, s);
  }

  function tells(callee, name, full, values, node, s) {
    const said = values.some((v) => speaks(v)), [value = UNKNOWN] = values;
    if (STATE.test(name) && !NOT_STATE.test(name) && (name !== 'set' || !isMember(callee))) {
      const shown = said || (isErrorName(name) && !isEmpty(value) && (s.aware || isTrue(value))) || (POSITIVE.test(name) && value.known && value.value === false)
        || (s.aware && MESSAGES.test(name) && Boolean(textOf(value))) || (value.body && isReadLater(callState(node), s));
      if (!shown) return;
      const state = callState(node);
      if (!isStateShown(state, s)) { s.note = { why: 'unshown', name: state?.name, ...range(s.path, node) }; throw STOP; }
      tell('message', node, s, { state, value: value.body || value.about ? value : { ...value, about: 'error' } });
    }
    if (s.aware && GOES.test(name) && ERROR_TEXT.test(textOf(value))) tell('page', node, s);
    if (PUTS_AWAY.test(full)) return;
    if (DISPLAYS.test(full) ? s.aware || said : OPENS.test(name) && (said || (s.aware && (isErrorName(name) || values.some((v) => textOf(v)))))) tell('toast', node, s);
  }

  /** `error` of \`const [error, setError] = useState('')\`, from a call to `setError`. */
  function callState(node) {
    const setter = calleeOf(node) || node, binding = setter?.type === 'Identifier' && find(setter.name, setter);
    const pattern = binding?.node?.id;
    return pattern?.type === 'ArrayPattern' && binding.keys[0] === 1 && /^useState$/.test(lastName(binding.value?.callee) || '') ? pattern.elements[0] || { name: '' } : null;
  }
  const isStateShown = (state, s) => !state || (state.name && (project.contentOf(s.path).match(new RegExp(`(?<![\\w$.])${state.name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')) || []).length > 1);
  const isReadLater = (state, s) => Boolean(state?.name) && new RegExp(`(?<![\\w$.])${state.name.replace(/\$/g, '\\$')}\\??\\.(?:error|message|errors|detail|ok|success)\\b`).test(project.contentOf(s.path));

  function handle(run, param, error, node, s) {
    s.note = { why: 'empty', ...range(s.path, node) };
    return within('error', s, () => { if (param) bind(param, error, s); return run(); });
  }

  /** Runs a function that is written in the project, with what is known about its arguments. */
  function invoke({ fn, path }, values, s) {
    if (s.depth > 4 || s.active.has(fn)) return UNKNOWN;
    const { path: before, maybe } = s;
    Object.assign(s, { path, maybe: [], depth: s.depth + 1 });
    s.active.add(fn);
    let end, ways;
    try { end = body(fn, values, s); ways = s.maybe; } finally { Object.assign(s, { path: before, maybe, depth: s.depth - 1 }); s.active.delete(fn); }
    if (end.type === 'stop') throw end;
    const thrown = [end, ...ways].filter((w) => w.type === 'throw'), given = [end, ...ways].filter((w) => w.type === 'return').map((w) => w.value);
    if (thrown.length && fn.async) return { promise: { fails: thrown[0].value } };
    if (thrown.length && !given.length) throw thrown[0];
    s.maybe.push(...thrown);
    const value = telling(given);
    return fn.async ? promised({ value }) : value;
  }

  const telling = (values) => values.find((v) => v.promise?.fails || v.about === 'error') || values.find((v) => matters(v)) || values[0] || NOTHING;

  function body(fn, values, s) {
    try {
      if (values) fn.params.forEach((param, i) => bind(param, param.type === 'RestElement' ? UNKNOWN : values[i] || NOTHING, s));
      if (fn.body.type !== 'BlockStatement') return giveBack(fn.body, s);
      return block(fn.body.body, s) || new End('return', NOTHING);
    } catch (end) { if (end instanceof End) return end; throw end; }
  }

  /** Runs a function that was given to `then`, `catch` or `map`, written there or named. */
  function pass(node, values, s) {
    const value = evaluate(node, s);
    if (value.fn) return invoke(value, values, s);
    return node.type === 'Identifier' || isMember(node) ? apply(node, values, node, s) : (escape(node, 'a function', values, s), UNKNOWN);
  }

  function settle(run) {
    try { return promised({ value: run() }); } catch (end) { if (end instanceof End && end.type === 'throw') return { promise: { fails: end.value } }; throw end; }
  }

  function onPromise(object, name, args, s) {
    const { fails, gives } = object.promise, [first, second] = args;
    const recover = (handler) => settle(() => handle(() => pass(handler, [fails], s), null, fails, handler, s));
    if (name === 'then') return fails ? (second ? recover(second) : object) : first ? settle(() => pass(first, [gives], s)) : object;
    if (name === 'catch') return fails && first ? recover(first) : object;
    if (name === 'finally') { if (first) pass(first, [], s); return object; }
    if (name === 'throwOnError' && gives?.props?.error) return { promise: { fails: gives.props.error } };
    return object; // `db.select().from(…).where(…)` is still the same query.
  }

  /** A list in which one of the requests failed. */
  function onList(each, name, args, s) {
    if (/^(?:map|flatMap)$/.test(name)) return { each: pass(args[0], [each], s) };
    if (name === 'forEach') { pass(args[0], [each], s); return NOTHING; }
    if (!/^(?:filter|find|some|every)$/.test(name)) return UNKNOWN;
    const truth = isTrue(pass(args[0], [each], s));
    if (truth === null) return UNKNOWN;
    if (name === 'filter') return truth ? { each, about: 'error' } : UNKNOWN;
    return name === 'find' ? (truth ? each : UNKNOWN) : known(truth, truth === (name === 'some') ? 'error' : undefined);
  }

  function together(name, list) {
    const items = list.items || (list.each && [list.each]);
    if (list.promise) return list;
    if (!items) return { promise: { gives: UNKNOWN } };
    const shape = (values) => ({ promise: { gives: list.items ? { items: values } : { each: values[0] } } });
    if (name === 'allSettled') return shape(items.map((v) => (v.promise ? { props: v.promise.fails ? { status: known('rejected', 'error'), reason: v.promise.fails, value: GAP } : { status: known('fulfilled'), value: v.promise.gives } } : UNKNOWN)));
    return items.find((v) => v.promise?.fails) || shape(items.map((v) => v.promise?.gives || v));
  }

  function call(node, s) {
    const callee = calleeOf(node), args = argumentsOf(node), name = lastName(callee) || '';
    const object = isMember(callee) ? evaluate(callee.object, s) : holds(callee, s) ? evaluate(callee, s) : null;
    if (s.hit && object) {
      if (object.promise) return onPromise(object, name, args, s);
      if (object.sending && !SENDS.test(name)) return object;
      if (!read(object, callee)) return known(undefined, object.about);
      if (object.reply && READS.test(name)) return object.body ? { promise: { gives: name === 'json' ? object.body : { truthy: true, about: 'error', from: object.body } } }
        : name === 'json' ? { promise: { fails: failure() } } : { promise: { gives: { truthy: true } } };
      const each = object.each || object.items?.find((item) => matters(item));
      if (each && args.length) return onList(each, name, args, s);
    }
    if (SAME.test(name) && args.length) return evaluate(args[0], s);
    const values = each(args, s);
    if (!s.hit) return UNKNOWN;
    const full = dotted(callee);
    if (/^Promise\.(?:all|allSettled|race|any)$/.test(full)) return together(name, values[0] || UNKNOWN);
    if (full === 'Promise.resolve') return promised({ value: values[0] || NOTHING });
    if (full === 'Promise.reject') return { promise: { fails: thrownValue(values[0]) } };
    if (full === 'Object.assign' && values[0]?.props) return { ...values[0], props: Object.assign({}, ...values.map((v) => v.props)) };
    if (full === 'JSON.parse') return values[0]?.from || UNKNOWN;
    if (full === 'JSON.stringify' || full === 'String') return { ...UNKNOWN, about: values[0]?.about, truthy: true };
    if (full === 'Boolean') return isTrue(values[0] || NOTHING) === null ? { about: values[0].about } : known(isTrue(values[0]), values[0].about);
    if (full === 'Array.isArray') return values[0]?.known || values[0]?.props ? known(false, values[0].about || 'gap') : values[0]?.items ? known(true) : UNKNOWN;
    if (/(?:Error|Exception)$/.test(name) && (node.type === 'NewExpression' || full === 'Error' || full === 'createError')) return { ...failure(), raw: false, made: name, rest: UNKNOWN };
    if (/^use(?:Memo|State)$/.test(name)) return name === 'useMemo' && values[0]?.fn ? invoke(values[0], [], s) : UNKNOWN;
    return apply(callee, values, node, s, object);
  }

  const thrownValue = (value = UNKNOWN) => (value.about === 'error' ? value : { ...failure(), raw: false, rest: UNKNOWN });

  /** What a call does once something has failed. */
  function apply(callee, values, node, s, object = null) {
    const name = lastName(callee) || '', full = dotted(callee), isTool = project.isTool(s.path);
    if (isTool && s.aware && /^console\.|\bstd(?:out|err)\.write$/.test(full)) tell('console', node, s);
    if (LOGS.test(full)) { if (s.note.why === 'empty') s.note = { ...s.note, why: 'logged' }; return NOTHING; }
    if (SERVER.test(rootOf(callee)) && /^(?:status|code|writeHead)$/.test(name) && values.length) { s.status = values[0]; return { sending: values[0] }; }
    sends(node, callee, name, object, values, s);
    const stands = target(callee), owner = stands?.param !== undefined && !stands.members.length ? project.open(s.path).functions[stands.param] : null;
    if (owner?.parent.type === 'NewExpression' && nameOf(owner.parent.callee) === 'Promise') {
      s.sends.push({ node: owner.parent, result: { value: stands.position ? { promise: { fails: thrownValue(values[0]) } } : promised({ value: values[0] || NOTHING }) } });
      throw STOP;
    }
    if (name === 'next' && owner) { if (values[0] && matters(values[0])) answer(known(500), values, node, s); s.passed = true; throw STOP; }
    const own = project.resolve(s.path, stands);
    let given = null;
    if (own && (s.aware || values.some((v) => matters(v)))) {
      const before = s.ends.length;
      // A shared `showToast()` is best pointed at where it is called.
      try { given = invoke({ path: own.path, fn: project.open(own.path).functions[own.fn] }, values, s); } finally { for (const end of s.ends.slice(before)) if (end.verdict === 'shows') Object.assign(end, range(s.path, node)); }
    }
    if (STATE.test(name) && values[0]?.fn) values[0] = mark(invoke(values[0], [UNKNOWN], s), s.aware);
    else if (!own) for (const value of values) if (value.fn && (s.aware || EFFECTS.test(name))) invoke(value, [], s);
    tells(callee, name, full, values, node, s);
    if (given) return given;
    if (stands?.param !== undefined && values.some((v) => matters(v)) && isDropped(node)) { s.sends.push({ param: stands, values, name, ...range(s.path, node) }); throw STOP; }
    if (isDropped(node) || node === callee) escape(node, full || name, values, s);
    return { about: [object, ...values].some((v) => v?.about === 'error') ? 'error' : undefined };
  }

  function block(statements, s) {
    for (const statement of statements) { const end = exec(statement, s); if (end) return end; }
    return null;
  }

  const EXECUTE = {
    BlockStatement: (node, s) => block(node.body, s),
    ExpressionStatement(node, s) {
      const value = evaluate(node.expression, s);
      if (value.promise?.fails) { s.floating = { node, error: value.promise.fails }; s.note = { why: 'floating', ...range(s.path, node) }; }
      return null;
    },
    VariableDeclaration(node, s) {
      for (const { id, init } of node.declarations) { const value = evaluate(init, s); if (s.hit || id.type === 'Identifier') bind(id, mark(value, s.aware), s); }
      return null;
    },
    ReturnStatement: (node, s) => giveBack(node.argument, s),
    ThrowStatement: (node, s) => new End('throw', thrownValue(evaluate(node.argument, s))),
    IfStatement(node, s) {
      const { way, about } = decide(node, s);
      if (about && way !== null && /^(?:unchecked|ignored)$/.test(s.note.why)) s.note = { why: 'quiet', ...range(s.path, node) };
      const branch = (next) => within(about, s, () => (next ? exec(next, s) : null));
      if (way !== null) return branch(way ? node.consequent : node.alternate);
      const ends = [branch(node.consequent), branch(node.alternate)];
      if (ends[0] && ends[1]) { s.maybe.push(ends[1]); return ends[0]; }
      if (ends[0] || ends[1]) s.maybe.push(ends[0] || ends[1]);
      return null;
    },
    TryStatement(node, s) {
      const { handler, finalizer } = node;
      // The failed call can also stand in the catch or finally block. The code is only there because something else failed.
      if (!s.hit && holds(handler, s)) {
        const { body: statements } = handler.body;
        const end = handle(() => {
          s.hit = true; // What the block says before the call reaches the user too.
          block(statements.slice(0, statements.findIndex((statement) => statement.start <= s.node.start && statement.end >= s.node.end)), s);
          s.hit = false;
          return exec(handler.body, s);
        }, handler.param, failure(), handler, s);
        return (finalizer && exec(finalizer, s)) || end;
      }
      if (!s.hit && holds(finalizer, s)) return exec(finalizer, s);
      const outer = s.maybe;
      s.maybe = [];
      let end = exec(node.block, s);
      const thrown = [end, ...s.maybe].filter((e) => e?.type === 'throw');
      s.maybe = [...outer, ...s.maybe.filter((e) => e.type !== 'throw')];
      if (handler && thrown.length) {
        const handled = handle(() => exec(handler.body, s), handler.param, thrown[0].value, handler, s);
        if (end?.type !== 'throw' && end) s.maybe.push(end);
        end = handled;
      } else if (thrown.length) { if (end?.type !== 'throw') s.maybe.push(...thrown); }
      return (finalizer && s.hit && exec(finalizer, s)) || end;
    },
    SwitchStatement(node, s) {
      const value = evaluate(node.discriminant, s), { cases } = node;
      const start = !s.hit ? cases.findIndex((c) => holds(c, s)) : cases.findIndex((c) => c.test && isTrue(compare('===', value, literalValue(c.test))));
      const at = start < 0 ? cases.findIndex((c) => !c.test) : start;
      const end = at < 0 ? null : within(value.about, s, () => block(cases.slice(at).flatMap((c) => c.consequent), s));
      return end?.type === 'break' ? null : end;
    },
    LabeledStatement: (node, s) => exec(node.body, s),
    BreakStatement: () => new End('break'),
    ContinueStatement: () => new End('break'),
    ExportNamedDeclaration: (node, s) => exec(node.declaration, s),
    ExportDefaultDeclaration(node, s) { evaluate(node.declaration, s); return null; },
  };
  for (const type of ['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']) EXECUTE[type] = loop;

  function loop(node, s) {
    if (node.init) { if (node.init.type === 'VariableDeclaration') exec(node.init, s); else evaluate(node.init, s); }
    for (const { id } of node.init?.declarations || []) if (id.type === 'Identifier' && !holds(node.init, s)) bind(id, UNKNOWN, s); // a counter differs in every round
    if (node.right) {
      const list = evaluate(node.right, s), left = node.left.declarations?.[0].id || node.left;
      if (s.hit) bind(left, node.type === 'ForOfStatement' ? list.each || list.items?.find((item) => matters(item)) || UNKNOWN : UNKNOWN, s);
    }
    if (node.test) evaluate(node.test, s);
    const end = exec(node.body, s);
    const endless = /^(?:For|While)Statement$/.test(node.type) && (!node.test || node.test.value === true);
    return !end && endless && s.hit ? STOP : end?.type === 'break' ? null : end;
  }

  function exec(node, s) {
    if (!node || (!s.hit && !holds(node, s) && node.type !== 'VariableDeclaration')) return null;
    try { return EXECUTE[node.type] ? EXECUTE[node.type](node, s) : null; } catch (end) { if (end instanceof End) return end; throw end; }
  }

  /**
   * `node` is the failed call and `result` what it gives: `{ thrown }` or `{ value }`. Or `given` is a handler that is
   * called with `params`. With `kept`, a variable already holds the failure when the function starts. Gives back how the
   * code around it ends and what its callers get.
   */
  return function run({ path, fn = null, node = null, result = null, given = null, params = null, kept = null, note }) {
    const s = { path, node, result, note, kept, hit: !node, aware: node || kept ? null : 'error', env: new Map(), ends: [], maybe: [], sends: [],
      active: new Set(fn ? [fn] : []), depth: 0, steps: 0, status: null, unsure: null, floating: null, passed: false };
    let end;
    if (given) { try { end = new End('return', pass(given, params, s)); } catch (stop) { if (!(stop instanceof End)) throw stop; end = stop; } }
    else if (fn) end = body(fn, params, s);
    else { let top = node; while (top.parent?.parent) top = top.parent; end = exec(top, s) || STOP; }
    const ways = [end, ...s.maybe], thrown = ways.filter((w) => w.type === 'throw'), told = s.ends.length > 0 || s.sends.length > 0;
    const leaves = thrown.length ? [{ thrown: thrown[0].value }] : [];
    if (!told && !thrown.length && !s.passed) {
      if (s.unsure) s.ends.push(s.unsure);
      else if (s.floating) leaves.push({ floating: s.floating });
      else leaves.push({ value: telling(ways.filter((w) => w.type === 'return').map((w) => w.value)) });
    }
    return { ends: s.ends, sends: s.sends, leaves, note: s.note, status: s.status, hit: s.hit };
  };
}
