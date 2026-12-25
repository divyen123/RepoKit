import { FUNCTIONS, isCall, isMember, lastName, objectValue, propertyName, requestMethod, textOf, unwrap } from '../impact/scan.js';
import { literal, nameOf, parseSource } from '../repository/sourceAnalysis.js';

// Opens one file so that a failure can be followed through it. Every node knows its parent, and every name
// leads to what it stands for.

const SKIP = new Set(['loc', 'start', 'end', 'extra', 'errors', 'comments', 'tokens', 'leadingComments', 'trailingComments', 'innerComments',
  'typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'parent', 'slot', 'names', 'returns', 'owner']);
const SCOPES = new Set(['BlockStatement', 'CatchClause', 'ForStatement', 'ForOfStatement', 'ForInStatement', 'SwitchStatement']);
/** These hand back the function they are given, so `const save = useCallback(…)` is still one function. */
export const SAME = /^(?:useCallback|useEvent|useEffectEvent|memo|forwardRef|observer|debounce|throttle|cache|(?:express)?asyncHandler|catchAsync(?:Errors)?|wrapAsync|async(?:Wrapper|Wrap)|tryCatch)$/i;
const REQUIRE = (node) => isCall(node) && nameOf(node.callee) === 'require' && literal(node.arguments[0]) !== null;

export const lineOf = (node) => node.loc?.start.line || 1;
export const isClass = (node) => node?.type === 'ClassDeclaration' || node?.type === 'ClassExpression';
/** `sql\`…\`` runs a query just like `sql(…)`. */
export const calleeOf = (node) => node.callee || node.tag;
export const argumentsOf = (node) => node.arguments || [];

export function find(name, node) {
  for (let at = node; at; at = at.parent) if (at.names?.has(name)) return at.names.get(name);
  return null;
}

export function functionAround(node) {
  for (let at = node.parent; at; at = at.parent) if (FUNCTIONS.has(at.type)) return at;
  return null;
}

/** Every name a pattern makes, with the path to its value: `{ data: { user } }` gives `user` the path data, user. */
function bind(names, pattern, base) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') names.set(pattern.name, base);
  else if (pattern.type === 'AssignmentPattern') bind(names, pattern.left, { ...base, fallback: pattern.right });
  else if (pattern.type === 'TSParameterProperty') bind(names, pattern.parameter, base);
  else if (pattern.type === 'RestElement') bind(names, pattern.argument, base);
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((item, at) => bind(names, item, { ...base, keys: [...base.keys, at] }));
  else if (pattern.type === 'ObjectPattern') {
    for (const p of pattern.properties) bind(names, p.type === 'RestElement' ? p.argument : p.value, p.type === 'RestElement' ? base : { ...base, keys: [...base.keys, nameOf(p.key)] });
  }
}

/** Looks through everything that does not change which function or object a value is. */
export function plain(node) {
  const value = unwrap(node);
  if (isCall(value)) {
    const name = lastName(value.callee) || '', first = value.arguments[0];
    if (SAME.test(name) && first) return plain(first);
    if (name === 'useMemo' && FUNCTIONS.has(first?.type)) return plain(first.body.type === 'BlockStatement' ? first.returns.at(-1)?.argument : first.body);
  }
  if (value?.type === 'LogicalExpression') return plain(isCall(unwrap(value.right)) || value.right.type === 'AssignmentExpression' ? value.right : value.left);
  if (value?.type === 'AssignmentExpression') return plain(value.right);
  return value;
}

/** `dirty ? save : undefined` and `onSave || save` hand over the same function as `save`. */
export function whole(node) {
  let value = node;
  while (value.parent && ((value.parent.type === 'ConditionalExpression' && value.slot !== 'test') || value.parent.type === 'LogicalExpression' || /^TS\w+Expression$/.test(value.parent.type))) value = value.parent;
  return value;
}

/** A value in a list of arguments, an array, an object or JSX, so a function can be handed over by its name. */
function isHandedOver(node) {
  const { slot, parent } = whole(node);
  return (slot === 'arguments' && isCall(parent)) || (slot === 'elements' && parent.type === 'ArrayExpression')
    || (slot === 'expression' && parent.type === 'JSXExpressionContainer')
    || (slot === 'value' && parent.type === 'ObjectProperty' && parent.parent.type === 'ObjectExpression');
}

export function openFile(path, content) {
  const { program } = parseSource(content, path);
  const file = { path, content, program, functions: [], calls: [], refs: [], elements: [], providers: [], assigned: new Map() };
  program.names = new Map();

  function read(node, scope, owner) {
    if (node.type === 'VariableDeclarator') {
      if (REQUIRE(node.init) && scope === program) { const names = new Map(); bind(names, node.id, { keys: [] }); for (const name of names.keys()) scope.names.set(name, { imported: name, keys: [] }); }
      else bind(scope.names, node.id, { value: node.init, node, keys: [] });
    } else if (node.type === 'ImportDeclaration') for (const { local } of node.specifiers) program.names.set(local.name, { imported: local.name, keys: [] });
    else if (node.type === 'ReturnStatement') owner?.returns.push(node);
    else if (node.type === 'ExportDefaultDeclaration') {
      if (node.declaration.type !== 'Identifier' && !node.declaration.id) file.assigned.set('default', node.declaration);
    } else if (node.type === 'AssignmentExpression' && isMember(node.left) && !owner) {
      const { left, right } = node, base = nameOf(left.object);
      if (base === 'module' && propertyName(left) === 'exports') file.assigned.set('default', right);
      else if (base === 'exports' || (isMember(left.object) && propertyName(left.object) === 'exports')) file.assigned.set(propertyName(left), right);
    } else if (node.type === 'JSXOpeningElement') {
      const context = node.name.type === 'JSXMemberExpression' && node.name.property.name === 'Provider' ? node.name.object : /Context$/.test(node.name.name || '') ? node.name : null;
      const value = context && node.attributes.find((a) => a.name?.name === 'value')?.value?.expression;
      if (value) file.providers.push({ context, value });
      if (node.name.type !== 'JSXIdentifier' || /^[A-Z]/.test(node.name.name)) node.index = file.elements.push(node) - 1;
    }
    if (isCall(node) || node.type === 'TaggedTemplateExpression') node.index = file.calls.push(node) - 1;
    else if ((node.type === 'Identifier' || isMember(node)) && isHandedOver(node)) node.index = file.refs.push(node) - 1;
  }

  function enter(node, scope, owner) {
    let inner = scope, within = owner;
    if (FUNCTIONS.has(node.type)) {
      Object.assign(node, { index: file.functions.push(node) - 1, owner, returns: [], names: new Map() });
      if (node.id) (node.type === 'FunctionDeclaration' ? scope : node).names.set(node.id.name, { value: node, keys: [] });
      node.params.forEach((param, position) => bind(node.names, param, { fn: node, position, keys: [] }));
      inner = within = node;
    } else if (SCOPES.has(node.type)) {
      node.names = new Map();
      bind(node.names, node.param, { keys: [] });
      inner = node;
    } else {
      if (isClass(node) && node.id) scope.names.set(node.id.name, { value: node, keys: [] });
      read(node, scope, owner);
    }
    for (const slot in node) {
      if (SKIP.has(slot)) continue;
      const value = node[slot];
      if (Array.isArray(value)) { for (const child of value) if (child?.type) { child.parent = node; child.slot = slot; enter(child, inner, within); } }
      else if (value?.type) { value.parent = node; value.slot = slot; enter(value, inner, within); }
    }
  }
  enter(program, program, null);
  return file;
}

/** The value of `this.name = …` in the constructor of a class. */
function setInConstructor(node, name) {
  const steps = node.body.body.find((m) => m.kind === 'constructor')?.body.body || [];
  return steps.map((step) => step.expression).find((e) => e?.type === 'AssignmentExpression' && e.left.object?.type === 'ThisExpression' && propertyName(e.left) === name)?.right;
}

/** `api.list`, where `api` is an object, a class or an instance made in the same file. */
function inside(node, members, depth) {
  const value = plain(node);
  if (!value || depth > 12) return null;
  if (!members.length) return FUNCTIONS.has(value.type) ? { fn: value.index, members } : target(value, depth + 1);
  if (value.type === 'ObjectExpression') {
    const property = value.properties.find((p) => p.type !== 'SpreadElement' && !p.computed && nameOf(p.key) === members[0]);
    return property ? inside(property.type === 'ObjectMethod' ? property : property.value, members.slice(1), depth + 1) : null;
  }
  if (isClass(value)) {
    const method = value.body.body.find((m) => m.key && nameOf(m.key) === members[0]);
    const found = method && (method.value || (FUNCTIONS.has(method.type) && method)) || setInConstructor(value, members[0]);
    return found ? inside(found, members.slice(1), depth + 1) : null;
  }
  if (value.type === 'NewExpression' && value.callee.type === 'Identifier') {
    const made = find(value.callee.name, value)?.value;
    if (isClass(made)) return inside(made, members, depth + 1);
  }
  const base = target(value, depth + 1);
  return base && { ...base, members: [...base.members, ...members] };
}

/**
 * What an expression stands for, as plain data: `fn` is a function in this file, `import` an imported name, `param`
 * something a caller passed in, `result` what a call gave back. `members` is the path after it, as in `api.orders.list`.
 */
export function target(node, depth = 0) {
  const members = [];
  let value = plain(node);
  while (isMember(value)) { members.unshift(propertyName(value)); value = plain(value.object); }
  if (!value || depth > 12) return null;
  if (FUNCTIONS.has(value.type)) return { fn: value.index, members };
  if (isCall(value)) return { result: target(value.callee, depth + 1), call: value.index, made: value.type === 'NewExpression', members };
  if (value.type === 'ThisExpression') {
    for (let at = value.parent; at; at = at.parent) if (isClass(at) || at.type === 'ObjectExpression') return inside(at, members, depth + 1) || { self: true, members };
    return { self: true, members };
  }
  if (value.type !== 'Identifier' && value.type !== 'JSXIdentifier') return null;
  const binding = find(value.name, value), name = value.name;
  if (!binding) return { global: name, name, members };
  const path = [...binding.keys, ...members];
  if (binding.imported) return { import: name, name, members: path };
  if (binding.fn) return (binding.fallback && !members.length && target(binding.fallback, depth + 1)) || { param: binding.fn.index, position: binding.position, name, members: path };
  const found = binding.value && inside(binding.value, path, depth + 1);
  return found ? { ...found, name } : { unknown: true, name, members: path };
}

const isEnv = (node) => isMember(node) && lastName(node.object) === 'env';

/** The pieces of `${BASE}/orders` or `BASE + '/orders'`: texts, and nodes for what is put in. */
function piecesOf(value) {
  if (value.type === 'TemplateLiteral') return value.quasis.flatMap((q, i) => [q.value.cooked ?? q.value.raw, value.expressions[i]]).filter(Boolean);
  if (value.type === 'BinaryExpression' && value.operator === '+') return [value.left, value.right].flatMap((side) => piecesOf(unwrap(side)));
  return [textOf(value) ?? value];
}

/**
 * The address a request goes to. What is only known at run time reads ":x", and `base` says what the first such part is.
 * A later part from another file reads ":{PATHS.orders}" until it is looked up there.
 */
export function address(node, depth = 0) {
  const value = unwrap(node);
  if (!value || depth > 6) return null;
  const line = lineOf(value), pieces = piecesOf(value);
  if (pieces[0] !== value) {
    let base = null;
    const text = pieces.map((piece, i) => {
      if (typeof piece === 'string') return piece;
      const known = address(piece, depth + 1);
      if (!i) base = known?.base || null;
      return known?.text && (!i || !known.base) ? known.text : i && known?.base?.import && !known.text ? `:{${[known.base.import, ...known.base.members].join('.')}}` : ':x';
    }).join('');
    return { text, line, base };
  }
  if (isEnv(value)) return { text: '', line, base: { env: propertyName(value) } };
  if (value.type === 'Identifier') {
    const binding = find(value.name, value);
    if (binding?.imported) return { text: '', line, base: { import: value.name, members: [] } };
    return binding?.value && !binding.keys.length ? address(binding.value, depth + 1) : null;
  }
  if (isMember(value)) { const base = target(value); return base?.import ? { text: '', line, base } : null; }
  if (value.type === 'LogicalExpression') return address(value.left, depth + 1) || address(value.right, depth + 1);
  if (value.type === 'NewExpression' && lastName(value.callee) === 'URL') {
    const path = address(value.arguments[0], depth + 1) || { text: ':x', line, base: null }, host = address(value.arguments[1], depth + 1);
    return { ...path, text: (host?.text || (host?.base ? ':x' : '')) + path.text, base: path.base || host?.base || null };
  }
  if (value.type === 'ObjectExpression') return address(objectValue(value, 'url'), depth + 1);
  return null;
}

/** The object a function returns, if it returns one. */
function returnedObject(node) {
  let value = plain(node);
  for (let i = 0; i < 4 && value?.type === 'Identifier'; i++) {
    const binding = find(value.name, value);
    value = binding?.value && !binding.keys.length ? plain(binding.value) : null;
  }
  return value?.type === 'ObjectExpression' ? value : null;
}

function membersOf(object) {
  const found = new Map();
  for (const p of object.properties) {
    const key = p.type !== 'SpreadElement' && !p.computed && nameOf(p.key);
    const stands = key && target(p.type === 'ObjectMethod' ? p : p.value);
    if (stands) found.set(key, stands);
  }
  return found;
}

const HTTP_GLOBALS = /^(?:fetch|\$fetch|ofetch)$/;
const VERB = /^(?:get|post|put|patch|delete)$/i;

/** Where a call goes and how: `fetch(url, { method })`, `axios({ url, method })`, `request('GET', url)` or `request(url, 'GET')`. */
function requestOf(node) {
  const args = argumentsOf(node), [first] = args, verb = literal(first);
  if (first?.type === 'ObjectExpression') {
    const method = objectValue(first, 'method');
    return { address: address(first), method: method ? literal(method)?.toUpperCase() ?? null : 'GET' };
  }
  if (verb && VERB.test(verb)) return { address: address(args[1]), method: verb.toUpperCase() };
  const later = !VERB.test(lastName(calleeOf(node)) || '') && args.slice(1).map(literal).find((text) => VERB.test(text || ''));
  return { address: address(first), method: later ? later.toUpperCase() : node.arguments ? requestMethod(node) : null };
}

/** Plain facts about an open file. They are kept for every file, while the syntax trees of a large project are not. */
export function describe(file) {
  const tops = new Map(), texts = new Map();
  function addTop(name, node, depth = 0) {
    const value = plain(node);
    if (!value || depth > 3) return;
    const stands = FUNCTIONS.has(value.type) ? { fn: value.index, members: [] } : isClass(value) || value.type === 'ObjectExpression' ? null : target(value);
    if (stands) tops.set(name, stands);
    const text = address(value);
    if (text) texts.set(name, text);
    if (value.type === 'ObjectExpression') for (const p of value.properties) {
      if (p.type !== 'SpreadElement' && !p.computed && nameOf(p.key)) addTop(`${name}.${nameOf(p.key)}`, p.type === 'ObjectMethod' ? p : p.value, depth + 1);
    }
    const made = isClass(value) ? value : value.type === 'NewExpression' && value.callee.type === 'Identifier' ? find(value.callee.name, value)?.value : null;
    if (isClass(made)) for (const m of made.body.body) {
      const method = m.value ? plain(m.value) : m;
      if (m.key && FUNCTIONS.has(method?.type)) tops.set(`${name}.${nameOf(m.key)}`, { fn: method.index, members: [] });
    }
  }
  for (const [name, binding] of file.program.names) {
    if (binding.imported) tops.set(name, { import: name, members: [] });
    else if (binding.value && !binding.keys.length) addTop(name, binding.value);
    else if (binding.value) { const stands = inside(binding.value, binding.keys, 0); if (stands) tops.set(name, stands); }
  }
  for (const [name, node] of file.assigned) addTop(name, node);

  const functions = file.functions.map((fn) => {
    const values = fn.body.type === 'BlockStatement' ? fn.returns.map((r) => r.argument).filter(Boolean) : [fn.body];
    const object = values.map(returnedObject).filter(Boolean).at(-1);
    const single = !object && values.length ? target(values.at(-1)) : null;
    const call = fn.slot === 'arguments' && isCall(fn.parent) ? { call: fn.parent.index, position: fn.parent.arguments.indexOf(fn) } : null;
    return { owner: fn.owner?.index ?? -1, line: lineOf(fn), gives: object ? membersOf(object) : null, returns: single, givenTo: call };
  });
  const calls = new Map();
  file.calls.forEach((node, i) => {
    const stands = target(calleeOf(node)), http = stands?.global && HTTP_GLOBALS.test(stands.members.at(-1) || stands.global);
    if (!stands || (stands.global && !http && !/^(?:globalThis|global|window)$/.test(stands.global) && !/^(?:prisma|db)$/.test(stands.global))) return;
    const args = argumentsOf(node);
    calls.set(i, { i, line: lineOf(node), fn: functionAround(node)?.index ?? -1, target: stands, made: node.type === 'NewExpression',
      ...requestOf(node), args: args.slice(0, 2).map((arg) => (arg.type === 'ObjectExpression' ? null : target(arg))),
      base: args[0]?.type === 'ObjectExpression' ? address(objectValue(args[0], 'baseURL') || objectValue(args[0], 'prefixUrl')) : null });
  });
  const listed = (nodes, name = (node) => node) => nodes.map((node, i) => ({ i, fn: functionAround(node)?.index ?? -1, target: target(name(node)) })).filter((item) => item.target);
  const refs = listed(file.refs), elements = listed(file.elements, (node) => node.name);
  const vars = [file.program, ...file.functions.flatMap((fn) => [fn, fn.body])].flatMap((scope) => [...(scope.names || [])])
    .filter(([, { value }]) => value && !FUNCTIONS.has(value.type) && !isClass(value))
    .map(([name, { value, keys }]) => ({ name, target: inside(value, keys, 0) })).filter((v) => v.target?.result || v.target?.import);
  const providers = file.providers.map(({ context, value }) => ({ context: target(context), gives: returnedObject(value) ? membersOf(returnedObject(value)) : new Map() }));
  return { path: file.path, tops, texts, functions, calls, refs, elements, vars, providers };
}
