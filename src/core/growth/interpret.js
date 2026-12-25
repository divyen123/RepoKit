import { bindingNames, literal, nameOf, walk } from '../repository/sourceAnalysis.js';
import { FUNCTIONS, isCall, isFunction, isMember, keyName, lastName, lineOf, memberName, unwrap } from './ast.js';
import { createBuilders } from './builders.js';
import { operation } from './filters.js';
import { createFinders } from './finders.js';
import { createLibrary, GLOBALS } from './library.js';
import { choice } from './plan.js';
import { looksLikeSql } from './sql.js';
import { columnOf } from './tables.js';
import { schemaCall, startSchema } from './validators.js';
import { cut, either, isRequest, itemOf, joinText, lastOf, list, native, NONE, number, object, plain, sizeOf, sometimes, text, unknown } from './values.js';

// Follows the code of a route on paper, without running it: into helpers, classes and other files, through
// loops and both sides of every `if`. What it keeps is the list of queries the route would send, and a plan
// that says which of them repeat and which replace each other.

const MAX_DEPTH = 16, MAX_CALLS = 5000;
/** These hand their callback a connection that works like the one they were started on. */
const TRANSACTION = /^(?:\$?transaction|withTransaction|begin|savepoint|tx|task)$/;

export function createInterpreter({ project, tables }) {
  const modules = new Map(), services = new Map(), active = new Set();
  let run = null; // The route being followed. Null while a value is worked out on the side.
  let depth = 0, calls = 0;

  const builders = createBuilders({ tables, call: (fn, args, self) => callFunction(fn, args, self), isOptional: (value) => (run ? run.maybe > (value.level ?? 0) : false), unread: (at) => run?.unread.push(at) });
  const finders = createFinders({ tables, changeBuilder: builders.change });
  const library = createLibrary({ call: (fn, args) => callFunction(fn, args), loop, settle, state: () => run || { loops: [], maybe: 0 } });
  const place = (node, scope) => ({ path: scope.path, line: lineOf(node) });
  const isFunctionValue = library.isFunction;

  function quietly(work) {
    const kept = run;
    run = null;
    try { return work(); } finally { run = kept; }
  }

  // --- Running queries, and the plan around them ---

  function execute(value) {
    if (value.result) return value.result;
    if (!value.query.relations.length) return unknown();
    const rows = { kind: 'rows', step: null };
    if (run) {
      rows.step = addStep(value, value.query);
      for (const other of value.others || []) addStep(value, other);
      if (value.counted) addStep(value, { ...value.query, aggregate: { fn: 'count', one: true }, order: [], limit: null, offset: null, include: [] });
    }
    const result = value.shape === 'one' ? itemOf(rows) : value.shape === 'pair' ? list([rows, unknown()]) : value.shape === 'counted' ? object([['rows', rows], ['count', unknown()]]) : value.style === 'sql' ? { ...rows, raw: true } : rows;
    value.result = result;
    return result;
  }
  function addStep({ path, line, style }, query) {
    const id = run.steps.length;
    run.steps.push({ id, path, line, style, query, via: [...new Set(run.trail.filter(Boolean))] });
    run.plan.push({ step: id });
    return id;
  }

  /** A query runs once something waits for it. */
  function settle(value, at) {
    if (value?.kind === 'query') return value.prepared || value.expression ? value : execute(value);
    if (value?.kind === 'text' && value.tag) { const query = builders.settleText(value, at); return query?.kind === 'query' ? execute(query) : value; }
    return value || NONE;
  }
  function settleDeep(value, at, levels = 2) {
    const done = settle(value, at);
    if (levels && done.kind === 'list') for (const item of done.items || []) settleDeep(item, at, levels - 1);
    if (levels && done.kind === 'object') for (const item of done.props.values()) settleDeep(item, at, levels - 1);
    return done;
  }

  function loop(size, at, body) {
    if (!run) return body();
    const outer = run.plan, inner = [];
    run.plan = inner; run.maybe++; run.loops.push(size);
    const result = body();
    run.plan = outer; run.maybe--; run.loops.pop();
    if (inner.length) outer.push({ loop: size, ...at, body: inner });
    return result;
  }

  /** Follows one side of a choice, and keeps its queries apart. */
  function capture(work, optional = true) {
    if (!run) return { plan: [], result: work() };
    const outer = run.plan, plan = [];
    run.plan = plan; run.maybe += optional ? 1 : 0;
    const result = work();
    run.plan = outer; run.maybe -= optional ? 1 : 0;
    return { plan, result };
  }
  const choose = (plans, fails) => { if (run) run.plan.push(...choice(plans, fails)); };

  // --- Names ---

  const moduleScope = (path) => ({ vars: new Map(), up: null, path, level: 0 });

  function moduleValue(path, name) {
    const found = project.locate(path, name);
    return found ? locatedValue(found) : undefined;
  }
  function locatedValue(found) {
    if (found.external) return { kind: 'external', from: found.external, name: found.name, names: [found.name] };
    if (found.name === '*') return { kind: 'module', path: found.path };
    const key = `${found.path}\0${found.name}`;
    if (!modules.has(key)) {
      modules.set(key, unknown({ names: [found.name] })); // also ends a circle of files that use each other
      modules.set(key, quietly(() => declaredValue(found.path, found.name, project.declared(found.path).get(found.name))));
    }
    const value = modules.get(key);
    return found.member ? member(value, found.member) : value;
  }
  function exportedValue(path, name) {
    const found = project.exported(path, name);
    return found ? locatedValue(found) : undefined;
  }

  function declaredValue(path, name, node) {
    const table = tables.symbols.get(`${path}\0${name}`), scope = moduleScope(path);
    if (table && node.type !== 'ClassDeclaration') return { kind: 'table', id: table, key: table };
    if (node.type !== 'VariableDeclarator') return declaration(node, scope, name) || evaluate(node, scope);
    const inner = { ...scope, up: scope };
    bind(node.id, node.init ? evaluate(node.init, scope) : NONE, inner);
    return inner.vars.get(name) || unknown({ names: [name] });
  }

  function declaration(node, scope, name = node.id?.name) {
    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') return { kind: 'class', node, scope, path: scope.path, name: node.id?.name || name };
    return isFunction(node) ? { kind: 'function', node, scope, path: scope.path, name: node.id?.name || (name === 'default' ? '' : name), self: scope.self } : null;
  }

  function variable(name, scope) {
    for (let owner = scope; owner; owner = owner.up) {
      if (!owner.vars.has(name)) continue;
      const held = owner.vars.get(name);
      if (!held?.lazy) return held;
      owner.vars.set(name, unknown({ names: [name] }));
      owner.vars.set(name, quietly(held.lazy));
      return owner.vars.get(name);
    }
    if (name === 'undefined') return NONE;
    return moduleValue(scope.path, name) || (GLOBALS.has(name) ? { kind: 'external', from: '', name, names: [name] } : unknown({ names: [name] }));
  }

  /** A value takes the name of its variable, so `db` and `prisma` can be told apart later. */
  const named = (value, name) => (value.kind === 'unknown' && !value.names?.length ? { ...value, names: [name] } : value.kind === 'function' && !value.name ? { ...value, name } : value);

  function bind(pattern, value, scope) {
    if (!pattern) return;
    if (pattern.type === 'Identifier') scope.vars.set(pattern.name, named(value, pattern.name));
    else if (pattern.type === 'AssignmentPattern') bind(pattern.left, withDefault(value, () => evaluate(pattern.right, scope)), scope);
    else if (pattern.type === 'RestElement') bind(pattern.argument, value, scope);
    else if (pattern.type === 'TSParameterProperty') bind(pattern.parameter, value, scope);
    else if (pattern.type === 'ObjectPattern') {
      const taken = new Set();
      for (const item of pattern.properties) {
        if (item.type === 'RestElement') { bind(item.argument, value.kind === 'object' ? object([...value.props].filter(([key]) => !taken.has(key)), { open: value.open }) : value, scope); continue; }
        const key = keyName(item);
        taken.add(key);
        bind(item.value, member(value, key), scope);
      }
    } else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((item, i) => item && bind(item, item.type === 'RestElement' ? value : element(value, i), scope));
  }

  /** `limit = 20` still lets the caller pick any limit. */
  function withDefault(value, fallback) {
    if (value.kind === 'none') return fallback();
    if (value.kind !== 'unknown') return value;
    const other = fallback();
    return other.kind === 'number' ? number(other.value, { request: isRequest(value) }) : other.kind === 'none' || !isRequest(value) ? value : { ...value, names: value.names };
  }

  /** `const [user] = rows` takes a row. With mysql2, `const [rows] = await db.query(…)` takes them all. */
  function element(value, i) {
    if (value.kind === 'list') return value.items ? value.items[i] || NONE : itemOf(value);
    if (value.kind === 'rows') return value.raw && i === 0 && tables.dialect === 'mysql' ? { ...value, raw: false } : itemOf(value);
    return itemOf(value);
  }

  // --- Members ---

  function member(target, name) {
    if (name === null || name === undefined) return itemOf(target);
    const more = () => unknown({ request: isRequest(target), names: [...(target.names || []), name], row: target.row });
    switch (target.kind) {
      case 'object': return target.props.get(name) || more();
      case 'module': return exportedValue(target.path, name) || (name === 'default' ? target : more());
      case 'external': return { ...target, names: [...target.names, name] };
      case 'table': { const column = columnOf(tables.tables.get(target.id), name); return column ? { kind: 'column', table: target.id, key: target.key, column } : more(); }
      case 'query': return target.alias ? { kind: 'column', table: null, key: target.alias, column: name } : more();
      case 'list': case 'rows':
        if (name === 'length' || name === 'size' || name === 'rowCount') return number(target.size?.fixed || null, { of: sizeOf(target) });
        if (target.kind === 'rows' && ['rows', 'data', 'recordset', 'results'].includes(name)) return { ...target, raw: false };
        return /^\d+$/.test(name) ? element(target, Number(name)) : more();
      case 'row': return unknown({ names: [name], row: target.step });
      case 'instance': return target.props.get(name) || classMember(target.cls, name, target) || { ...more(), names: [target.cls.name || '', name] };
      case 'class': {
        const item = target.node.body.body.find((part) => part.static && part.key && keyName(part) === name);
        if (item) return isFunction(item) ? { kind: 'function', node: item, scope: target.scope, path: target.path, name, self: target } : item.value ? quietly(() => evaluate(item.value, target.scope)) : more();
        const base = baseOf(target);
        return base ? member(base, name) : unknown({ names: [target.name || '', name] });
      }
      default: return more();
    }
  }

  // --- Classes, including the ones a framework hands to a constructor ---

  function baseOf(cls) {
    const base = cls.node.superClass && quietly(() => evaluate(cls.node.superClass, cls.scope));
    return base?.kind === 'class' ? base : null;
  }
  function classMember(cls, name, self) {
    for (let owner = cls, guard = 0; owner && guard < 8; owner = baseOf(owner), guard++) {
      const item = owner.node.body.body.find((part) => !part.static && part.key && isFunction(part) && keyName(part) === name);
      if (!item) continue;
      const fn = { kind: 'function', node: item, scope: owner.scope, path: owner.path, name, self };
      return item.kind === 'get' ? callFunction(fn, []) : fn;
    }
    return null;
  }

  function construct(cls, args) {
    const self = { kind: 'instance', cls, props: new Map(), names: [cls.name || ''] };
    return quietly(() => { fill(cls, args, self); return self; });
  }
  function fill(cls, args, self) {
    if (active.has(cls.node)) return;
    active.add(cls.node);
    const base = baseOf(cls), scope = { vars: new Map(), up: cls.scope, path: cls.path, level: 0, self, frame: { returns: [] } };
    const maker = cls.node.body.body.find((part) => part.kind === 'constructor');
    if (base && !maker) fill(base, args, self);
    for (const part of cls.node.body.body) if (part.type === 'ClassProperty' || part.type === 'ClassPrivateProperty') if (!part.static && part.key) self.props.set(keyName(part), part.value ? named(evaluate(part.value, scope), keyName(part)) : injected(part, cls.path) || unknown({ names: [keyName(part)] }));
    if (maker) {
      maker.params.forEach((param, i) => bindParam(param, args, i, scope));
      for (const param of maker.params) if (param.type === 'TSParameterProperty') for (const name of bindingNames(param.parameter)) self.props.set(name, scope.vars.get(name));
      runStatements(maker.body.body, scope);
    }
    active.delete(cls.node);
  }

  /** NestJS and Angular-style services: `constructor(private users: UsersService)` or `Repository<User>`. */
  function injected(node, path) {
    const inner = node.type === 'TSParameterProperty' ? node.parameter : node, type = inner.typeAnnotation?.typeAnnotation || inner.left?.typeAnnotation?.typeAnnotation;
    for (const mark of [...(node.decorators || []), ...(inner.decorators || [])]) {
      const call = mark.expression, first = isCall(call) && call.arguments[0];
      if (/^Inject(?:Repository|Model|Connection)$/.test(lastName(call.callee) || '') && first) {
        const model = finders.modelOf(unknown({ names: [literal(first) || (isMember(first) ? nameOf(first.object) : nameOf(first))] }));
        if (model) return model;
      }
    }
    const name = type?.type === 'TSTypeReference' ? nameOf(type.typeName) : null;
    if (!name) return null;
    const inside = (type.typeParameters || type.typeArguments)?.params?.[0];
    if (/^(?:Repository|TreeRepository|Model|ReturnModelType|Collection|EntityRepository)$/.test(name) && inside?.type === 'TSTypeReference') return finders.modelOf(unknown({ names: [nameOf(inside.typeName)] }));
    const cls = moduleValue(path, name);
    if (cls?.kind !== 'class') return null;
    if (!services.has(cls.node)) { services.set(cls.node, unknown({ names: [name] })); services.set(cls.node, construct(cls, [])); }
    return services.get(cls.node);
  }

  function bindParam(param, args, i, scope) {
    if (param.type === 'RestElement') { bind(param.argument, list(args.slice(i)), scope); return; }
    const given = args[i], missing = !given || given.kind === 'none';
    if (!missing) { bind(param, given, scope); return; }
    const inner = param.type === 'TSParameterProperty' ? param.parameter : param;
    const value = quietly(() => injected(param, scope.path));
    if (value) bind(inner.type === 'AssignmentPattern' ? inner.left : inner, value, scope);
    else if (inner.type === 'AssignmentPattern') bind(inner.left, evaluate(inner.right, scope), scope);
    else bind(inner, given && args.length > i ? given : unknown(), scope);
  }

  // --- Calls ---

  function callFunction(fn, args = [], self) {
    if (fn?.kind === 'native') return fn.run(args) || unknown();
    const node = fn?.node;
    if (!node?.body || active.has(node) || depth >= MAX_DEPTH) return unknown();
    if (++calls > MAX_CALLS) { if (run) run.partial = true; return unknown(); }
    run?.visited.add(node);
    active.add(node); depth++; run?.trail.push(fn.name || '');
    const isArrow = node.type === 'ArrowFunctionExpression', frame = { returns: [] };
    const scope = { vars: new Map(), up: fn.scope, path: fn.path, frame, level: run?.maybe ?? 0, self: isArrow ? fn.scope?.self ?? fn.self : self || fn.self };
    try {
      node.params.forEach((param, i) => bindParam(param, args, i, scope));
      let value;
      if (node.body.type === 'BlockStatement') {
        const isDone = runStatements(node.body.body, scope), { returns } = frame;
        value = (isDone && returns.length ? returns : [...returns, NONE]).reduce((a, b) => either(a, b)); // without a `return` at its end, a function may give nothing back
      } else value = evaluate(node.body, scope);
      return node.async ? settle(value, place(node, scope)) : value;
    } finally { active.delete(node); depth--; run?.trail.pop(); }
  }

  /** `runWithConcurrency(items, 3, async (item) => …)`: the callback runs once per item, whoever does the looping. */
  function repeats(fn, i) {
    const param = nameOf(fn.node.params[i]?.left || fn.node.params[i]);
    if (!param) return false;
    let isCalled = false, hasLoop = false;
    walk(fn.node.body, (node) => {
      if (/^(?:For|While|DoWhile)/.test(node.type) || (isCall(node) && isMember(node.callee) && /^(?:map|forEach|reduce|from)$/.test(memberName(node.callee) || ''))) hasLoop = true;
      if (isCall(node) && nameOf(node.callee) === param) isCalled = true;
    });
    return isCalled && hasLoop;
  }

  const isSized = (value) => value.kind === 'rows' || value.kind === 'list' || Boolean(value.size);

  function eachItem(items, fn, at) {
    const results = library.each(items, at, (item, i) => settle(callFunction(fn, [item, number(i)]), at));
    return { ...list([]), items: undefined, size: sizeOf(items), item: results[0] };
  }

  function invoke(fn, args, at, self) {
    if (fn.kind === 'native') return fn.run(args, at) || unknown();
    if (fn.kind === 'function') {
      const callback = args.findIndex(isFunctionValue), items = callback < 0 ? null : args.find(isSized);
      if (run && items && args[callback].kind === 'function' && repeats(fn, callback)) return eachItem(items, args[callback], at);
      return callFunction(fn, args, self);
    }
    if (fn.kind === 'query' && fn.expression) return builders.read({ target: fn, name: '', args, at }) || unknown();
    const name = lastOf(fn), isLibrary = (from) => fn.kind === 'external' && fn.from.startsWith(from);
    if (name === 'promisify' && args.length) return args[0];
    if (isLibrary('drizzle-orm') || (fn.kind === 'unknown' && args.some((arg) => arg.kind === 'column' || arg.kind === 'filter'))) { const found = builders.operator(name, args); if (found) return found; }
    if (isLibrary('typeorm')) { const found = finders.operatorValue(name, args, operation); if (found) return found; }
    if (fn.kind === 'external' && !fn.from) { const found = library.globalCall(name, args); if (found) return found; }
    if (name === 'sql' && args.length === 1 && !looksLikeSql(plain(args[0]) || '')) return args[0];
    return builders.startCall(fn, args, at) || callUnknown(args, at, fn);
  }

  /** A function from a library, or one that cannot be found. Its callbacks still run, with `given` or once per item if it gets a list. */
  function callUnknown(args, at, target, given = []) {
    const callbacks = args.filter((arg) => arg.kind === 'function'), items = args.find(isSized);
    if (callbacks.length) {
      if (!run) return callbacks[0]; // a wrapper made while loading, such as cache(fn) or asyncHandler(fn)
      // `pMap(items, fn)` goes through a list. `useEffect(fn, [id])` does not.
      if (items && args.indexOf(items) < args.indexOf(callbacks[0])) return eachItem(items, callbacks[0], at);
      return callbacks.map((fn) => settle(callFunction(fn, given), at))[0];
    }
    if (run) for (const arg of args) for (const key of ['queryFn', 'mutationFn', 'fetcher', 'handler', 'loader']) { // useQuery({ queryFn })
      const inner = arg.kind === 'object' && arg.props.get(key);
      if (inner?.kind === 'function') return settle(callFunction(inner, []), at);
    }
    const waited = args.map((arg) => (!run ? arg : arg.kind === 'query' ? settle(arg, at) : arg.items?.some((item) => item.kind === 'query') ? library.waitAll(arg, at) : arg));
    const first = waited.find((arg, i) => arg.kind === 'rows' || arg.kind === 'row' || arg !== args[i]);
    return first || unknown({ request: isRequest(target) || args.some(isRequest), ...(items ? { size: sizeOf(items) } : {}) });
  }

  /** The table that a loaded row or a new document belongs to. */
  const tableOf = (value) => (run && value ? value.draft || (value.kind === 'row' && run.steps[value.step]?.query.relations[0]?.table) || null : null);

  function method(target, name, args, at) {
    const table = tableOf(target), write = table && finders.rowMethod(table, Boolean(target.draft), name, at);
    if (write) return startedWith(args, write, name, at);
    if (name === 'batch' && args[0]?.items) return { ...args[0], items: args[0].items.map((item) => settle({ ...item, prepared: false }, at)) };
    const read = target.kind === 'query' && target.style !== 'mongoose' ? builders.read({ target, name, args, at }) : finders.read({ target, name, args, at, given: tableOf(args[0]) }) || (['object', 'instance', 'function', 'list', 'module'].includes(target.kind) && !['text'].includes(args[0]?.kind) ? undefined : builders.read({ target, name, args, at }));
    const own = ['object', 'instance', 'module'].includes(target.kind) ? member(target, name) : null;
    if (isFunctionValue(own)) return invoke(own, args, at, target.kind === 'module' ? undefined : target);
    if (read) return startedWith(args, read, name, at);
    if (name === 'then') { const result = settle(target, at); return isFunctionValue(args[0]) ? settle(callFunction(args[0], [result]), at) : result; }
    if (name === 'catch' || name === 'finally') {
      const result = settle(target, at), after = isFunctionValue(args[0]) ? capture(() => settle(callFunction(args[0]), at)).plan : [];
      choose([[], after], name === 'catch');
      return result;
    }
    if (name === 'bind') return target;
    if (name === 'call' || name === 'apply') if (target.kind === 'function') return callFunction(target, args.slice(1), args[0]);
    if (target.kind === 'schema') return schemaCall(target, name, args);
    const found = startSchema(target, name, args) || library.builtin(target, name, args, at) || library.listMethod(target, name, args, at);
    if (found) return found;
    const fn = own || member(target, name);
    return isFunctionValue(fn) ? invoke(fn, args, at, target) : callUnknown(args, at, target, TRANSACTION.test(name) ? [{ ...target, isConnection: true }] : []);
  }

  /** The older style says in a function what comes next: `db.query(sql, (error, rows) => …)`. */
  function startedWith(args, value, name, at) {
    const next = name === 'each' ? args.find((arg) => arg.kind === 'function') : args.at(-1);
    if (!run || next?.kind !== 'function' || value.kind !== 'query' || value.prepared || !['sql', 'mongoose'].includes(value.style)) return started(value);
    const found = settle(value, at), result = found.kind === 'rows' ? { ...found, raw: false } : found;
    if (name === 'each') library.each(result, at, (row) => callFunction(next, [NONE, row]));
    else callFunction(next, [NONE, result]);
    return found;
  }

  function started(value) {
    if (value.kind !== 'query') return value;
    value.level ??= run?.maybe ?? 0;
    return value.run ? execute(value) : value;
  }

  function argumentsOf(nodes, scope) {
    return nodes.flatMap((node) => {
      if (node.type !== 'SpreadElement') return [evaluate(node, scope)];
      const value = evaluate(node.argument, scope);
      if (value.kind === 'list' && value.items) return value.items.map((item) => (value.optional ? sometimes(item) : item));
      return [{ kind: 'spread', value }];
    });
  }

  function callExpression(node, scope) {
    const callee = unwrap(node.callee), at = place(node, scope);
    if (callee.type === 'Import') return importFile(node.arguments[0], scope);
    if (callee.type === 'Super') { const cls = scope.self?.cls && baseOf(scope.self.cls); if (cls) fill(cls, argumentsOf(node.arguments, scope), scope.self); return NONE; }
    if (nameOf(callee) === 'require' && literal(node.arguments[0])) return importFile(node.arguments[0], scope);
    if (isMember(callee)) {
      const target = callee.object.type === 'Super' ? scope.self?.cls && baseOf(scope.self.cls) ? { ...scope.self, cls: baseOf(scope.self.cls) } : unknown() : evaluate(callee.object, scope);
      const name = memberName(callee) ?? (callee.computed ? evaluate(callee.property, scope).text : null) ?? '';
      return method(target, name, argumentsOf(node.arguments, scope), at);
    }
    const fn = evaluate(callee, scope);
    return started(invoke(fn, argumentsOf(node.arguments, scope), at));
  }

  /** `await import('./x.js')` and `require('./x')` use the same links as an ordinary import. */
  function importFile(node, scope) {
    const source = literal(node), path = source && project.resolve(scope.path, source);
    if (!path) return unknown();
    if (path.startsWith('npm:')) return { kind: 'external', from: path.slice(4), name: '*', names: [path.slice(4)] };
    return exportedValue(path, 'default') || { kind: 'module', path };
  }

  // --- Expressions ---

  function evaluate(start, scope) {
    let node = start;
    while (node && node.type !== 'AwaitExpression' && unwrapOnce(node)) node = unwrapOnce(node);
    switch (node?.type) {
      case undefined: case 'NullLiteral': return node ? { kind: 'none', null: true } : NONE;
      case 'StringLiteral': return text(node.value, place(node, scope));
      case 'NumericLiteral': return number(node.value);
      case 'BooleanLiteral': return text(String(node.value));
      case 'BigIntLiteral': return number(Number(node.value));
      case 'RegExpLiteral': return { kind: 'regex', starts: node.pattern.startsWith('^') && !node.flags.includes('i') };
      case 'Identifier': return variable(node.name, scope);
      case 'ThisExpression': return scope.self || unknown({ names: ['this'] });
      case 'AwaitExpression': case 'YieldExpression': return settle(evaluate(node.argument, scope), place(node, scope));
      case 'TemplateLiteral': return template(node, scope);
      case 'TaggedTemplateExpression': return taggedTemplate(node, scope);
      case 'CallExpression': case 'OptionalCallExpression': return callExpression(node, scope);
      case 'NewExpression': return create(node, scope);
      case 'MemberExpression': case 'OptionalMemberExpression': return memberExpression(node, scope);
      case 'ArrayExpression': return arrayExpression(node, scope);
      case 'ObjectExpression': return objectExpression(node, scope);
      case 'BinaryExpression': return binary(node, scope);
      case 'LogicalExpression': return logical(node, scope);
      case 'ConditionalExpression': {
        evaluate(node.test, scope);
        const yes = capture(() => evaluate(node.consequent, scope)), no = capture(() => evaluate(node.alternate, scope));
        choose([yes.plan, no.plan]);
        return either(yes.result, no.result);
      }
      case 'AssignmentExpression': return assign(node, scope);
      case 'UnaryExpression': {
        const value = evaluate(node.argument, scope);
        if (node.operator === '-' && value.kind === 'number') return { ...value, value: value.value === null ? null : -value.value };
        return node.operator === '+' ? library.globalCall('Number', [value]) : node.operator === 'void' ? NONE : unknown();
      }
      case 'SequenceExpression': return node.expressions.map((item) => evaluate(item, scope)).at(-1);
      case 'ClassExpression': return declaration(node, scope);
      case 'ImportExpression': return importFile(node.source, scope);
      case 'JSXElement': case 'JSXFragment': return markup(node, scope);
      case 'UpdateExpression': case 'Super': case 'MetaProperty': return unknown();
      default:
        if (FUNCTIONS.has(node.type)) return { kind: 'function', node, scope, path: scope.path, name: node.id?.name || '', self: scope.self };
        return unknown();
    }
  }
  const unwrapOnce = (node) => (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression', 'ParenthesizedExpression', 'ChainExpression'].includes(node.type) ? node.expression : null);

  function pieces(node, scope) {
    return node.quasis.flatMap((part, i) => [text(part.value.cooked ?? part.value.raw), ...(node.expressions[i] ? [evaluate(node.expressions[i], scope)] : [])]);
  }
  const template = (node, scope) => joinText(pieces(node, scope), place(node, scope));
  function taggedTemplate(node, scope) {
    const tag = evaluate(node.tag, scope), name = lastOf(tag) || lastName(node.tag) || '';
    if (tag.kind === 'function') return callFunction(tag, [list([]), ...node.quasi.expressions.map((item) => evaluate(item, scope))]);
    return builders.tagged(name, pieces(node.quasi, scope), place(node, scope)) || unknown();
  }

  function create(node, scope) {
    const cls = evaluate(node.callee, scope), args = argumentsOf(node.arguments, scope);
    if (cls.kind === 'class' && !tables.models.has(cls.name)) return construct(cls, args);
    const model = cls.kind === 'external' ? null : finders.modelOf(cls);
    if (model) return unknown({ names: [], draft: model.table }); // a new document that is not saved yet
    const made = cls.kind === 'external' && !cls.from ? library.construct(cls.name, args) : null;
    return made || unknown({ names: [], request: args.some(isRequest) });
  }

  function memberExpression(node, scope) {
    const target = evaluate(node.object, scope), name = memberName(node);
    if (name !== null) return member(target, name);
    const key = evaluate(node.property, scope);
    if (key.kind === 'text' && !key.parts.length) return member(target, key.text);
    if (key.kind === 'number' && key.value !== null) return member(target, String(key.value));
    return target.kind === 'object' ? [...target.props.values()][0] || unknown() : ['list', 'rows'].includes(target.kind) ? itemOf(target) : unknown({ request: isRequest(target) });
  }

  const born = () => ({ level: run?.maybe ?? 0, loops: run?.loops.length ?? 0 });
  function arrayExpression(node, scope) {
    const items = [];
    let size = null, ends = null;
    for (const item of node.elements) {
      const isSpread = item?.type === 'SpreadElement', value = item ? evaluate(isSpread ? item.argument : item, scope) : NONE;
      if (isSpread && !(value.kind === 'list' && value.items)) { size = sizeOf(value); ends = cut({ items, ...ends }, value); continue; }
      const parts = isSpread ? value.items.map((part) => (value.optional ? sometimes(part) : part)) : [value.loose ? { ...value, loose: false } : value];
      items.push(...parts);
      ends?.tail.push(...parts);
    }
    return list(items, { ...born(), ...(size ? { size, ...ends, item: items[0], items: items.length ? items : undefined } : {}) });
  }

  function objectExpression(node, scope) {
    const made = object([], born());
    for (const item of node.properties) {
      if (item.type === 'SpreadElement') {
        const value = evaluate(item.argument, scope);
        if (value.kind === 'object') { for (const [key, part] of value.props) made.props.set(key, value.optional ? sometimes(part) : part); made.open ||= value.open; }
        else if (value.kind !== 'none') made.open = true;
        continue;
      }
      const key = item.computed ? computedKey(evaluate(item.key, scope)) : keyName(item);
      if (key === null) { made.open = true; continue; }
      made.props.set(key, item.type === 'ObjectMethod' ? { kind: 'function', node: item, scope, path: scope.path, name: key, self: made } : named(evaluate(item.value, scope), key));
    }
    return made;
  }
  /** `[Op.or]` in Sequelize reads the same as `$or` in MongoDB. */
  const computedKey = (value) => (value.kind === 'text' && !value.parts.length ? value.text : value.names?.at(-2) === 'Op' ? `$${value.names.at(-1)}` : null);

  function binary(node, scope) {
    const left = node.left.type === 'PrivateName' ? unknown() : evaluate(node.left, scope), right = evaluate(node.right, scope);
    if (node.operator === '+' && (left.kind === 'text' || right.kind === 'text')) return joinText([left, right], place(node, scope));
    if (!'+-*/%**'.includes(node.operator)) return unknown();
    const [a, b] = [left.kind === 'number' ? left.value : null, right.kind === 'number' ? right.value : null], more = { request: isRequest(left) || isRequest(right), of: left.of || right.of };
    if (a === null || b === null) return left.kind === 'number' || right.kind === 'number' ? number(null, more) : unknown({ request: more.request });
    const result = { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b, '**': a ** b }[node.operator];
    const isOpen = [left, right].some((side) => isRequest(side) && !side.capped); // (page - 1) * 50 has no upper end
    return number(result, { ...more, capped: !isOpen && Boolean(left.capped || right.capped) });
  }

  function logical(node, scope) {
    const left = evaluate(node.left, scope), right = capture(() => evaluate(node.right, scope));
    choose([right.plan]);
    if (node.operator === '&&') return left.kind === 'none' ? left : right.result.kind === 'none' ? right.result : { ...right.result, optional: true, orNull: false };
    if (left.kind === 'none') return right.result;
    if (right.result.kind === 'number' && (left.kind === 'unknown' || (left.kind === 'number' && left.value === null))) return number(right.result.value, { request: isRequest(left) });
    if (left.kind === 'unknown' && !isRequest(left) && right.result.kind !== 'unknown' && right.result.kind !== 'none') return right.result;
    return left.optional ? { ...left, optional: false } : left;
  }

  function assign(node, scope) {
    const target = unwrap(node.left), value = evaluate(node.right, scope);
    const mix = (old) => (node.operator === '=' ? value : node.operator === '+=' ? (old?.kind === 'text' || value.kind === 'text' ? joinText([old, value]) : unknown()) : ['||=', '??='].includes(node.operator) ? (old?.kind === 'none' || !old ? value : old) : unknown());
    if (target.type === 'Identifier') {
      let owner = scope;
      while (owner && !owner.vars.has(target.name)) owner = owner.up;
      if (!owner) return value;
      const old = variable(target.name, owner), next = named(mix(old), target.name);
      owner.vars.set(target.name, run && run.maybe > (owner.level ?? 0) ? either(old, next) : next);
    } else if (isMember(target)) {
      const holder = evaluate(target.object, scope), key = memberName(target) ?? computedKey(target.computed ? evaluate(target.property, scope) : NONE);
      if (holder.kind !== 'object' && holder.kind !== 'instance') return value;
      if (key === null) { holder.open = true; return value; }
      const isLater = run && holder.kind === 'object' && run.maybe > (holder.level ?? 0), old = holder.props.get(key);
      if (!isLater) holder.props.set(key, named(mix(old), key));
      else if (!old) holder.props.set(key, sometimes(named(value, key)));
    } else bind(target, value, scope);
    return value;
  }

  /** A server component can load rows while it renders, so its children are followed too. */
  function markup(node, scope) {
    const name = node.openingElement?.name;
    const props = object((node.openingElement?.attributes || []).filter((item) => item.type === 'JSXAttribute').map((item) => [item.name.name, item.value?.type === 'JSXExpressionContainer' ? evaluate(item.value.expression, scope) : item.value ? evaluate(item.value, scope) : text('true')]));
    for (const child of node.children) {
      if (child.type === 'JSXExpressionContainer' && child.expression.type !== 'JSXEmptyExpression') evaluate(child.expression, scope);
      else if (child.type === 'JSXElement' || child.type === 'JSXFragment') markup(child, scope);
    }
    if (name?.type === 'JSXIdentifier' && /^[A-Z]/.test(name.name)) {
      const component = variable(name.name, scope), isClient = component.path && project.program(component.path)?.directives?.some((item) => item.value.value === 'use client');
      if (component.kind === 'function' && !isClient) callFunction(component, [props]);
    }
    return unknown();
  }

  // --- Statements. Each returns true when nothing after it runs. ---

  function runStatements(statements, scope) {
    for (const node of statements) if (node.type === 'FunctionDeclaration') scope.vars.set(node.id.name, declaration(node, scope));
    for (let i = 0; i < statements.length; i++) {
      const node = statements[i], sides = sidesOf(node, scope), fails = node.type === 'TryStatement';
      if (!sides) { if (runStatement(node, scope)) return true; continue; }
      const [yes, no] = sides, finish = () => node.finalizer && runStatement(node.finalizer, scope);
      if (Boolean(yes.result) !== Boolean(no.result)) { // One side leaves, so everything after belongs to the other.
        const rest = capture(() => { finish(); return runStatements(statements.slice(i + 1), scope); }, false);
        choose(yes.result ? [yes.plan, [...no.plan, ...rest.plan]] : [[...yes.plan, ...rest.plan], no.plan], fails);
        return rest.result;
      }
      choose([yes.plan, no.plan], fails);
      finish();
      if (yes.result) return true;
    }
    return false;
  }

  /** Both ways through an `if`, or through a `try` and its `catch`. */
  function sidesOf(node, scope) {
    if (node.type === 'IfStatement') {
      evaluate(node.test, scope);
      return [capture(() => runStatement(node.consequent, scope)), node.alternate ? capture(() => runStatement(node.alternate, scope)) : { plan: [], result: false }];
    }
    if (node.type !== 'TryStatement' || !node.handler) return null;
    return [capture(() => runStatement(node.block, scope), false), capture(() => { const own = inner(scope); bind(node.handler.param, unknown(), own); return runStatement(node.handler.body, own); })];
  }

  function inner(scope) { return { vars: new Map(), up: scope, path: scope.path, frame: scope.frame, self: scope.self, level: run?.maybe ?? 0 }; }

  function runStatement(node, scope) {
    switch (node.type) {
      case 'ExpressionStatement': settle(evaluate(node.expression, scope), place(node, scope)); return false;
      case 'VariableDeclaration': for (const item of node.declarations) bind(item.id, item.init ? evaluate(item.init, scope) : NONE, scope); return false;
      case 'ReturnStatement': scope.frame?.returns.push(node.argument ? evaluate(node.argument, scope) : NONE); return true;
      case 'ThrowStatement': evaluate(node.argument, scope); return true;
      case 'BreakStatement': case 'ContinueStatement': return true;
      case 'BlockStatement': return runStatements(node.body, inner(scope));
      case 'IfStatement': return runStatements([node], scope);
      case 'TryStatement': {
        if (node.handler) return runStatements([node], scope);
        const leaves = runStatement(node.block, scope);
        runStatement(node.finalizer, scope);
        return leaves;
      }
      case 'LabeledStatement': return runStatement(node.body, scope);
      case 'ClassDeclaration': scope.vars.set(node.id.name, declaration(node, scope)); return false;
      case 'SwitchStatement': {
        evaluate(node.discriminant, scope);
        const own = inner(scope), sides = node.cases.map((item) => capture(() => runStatements(item.consequent.filter((part) => part.type !== 'BreakStatement'), own)));
        choose(sides.map((side) => side.plan));
        return sides.length > 0 && node.cases.some((item) => !item.test) && node.cases.every((item, i) => sides[i].result || !item.consequent.length);
      }
      case 'ForOfStatement': case 'ForInStatement': {
        const items = settle(evaluate(node.right, scope), place(node, scope));
        const source = node.type === 'ForInStatement' ? { ...list([]), items: undefined, size: { unknown: true } } : leavesEarly(node.body) ? { ...items, size: { ...sizeOf(items), most: true } } : items;
        library.each(source, place(node, scope), (item) => {
          const own = inner(scope);
          bind(node.left.type === 'VariableDeclaration' ? node.left.declarations[0].id : node.left, item, own);
          return runStatement(node.body, own);
        });
        return false;
      }
      case 'ForStatement': {
        const own = inner(scope);
        if (node.init) { if (node.init.type === 'VariableDeclaration') runStatement(node.init, own); else evaluate(node.init, own); }
        loop(countFrom(node, own), place(node, scope), () => runStatement(node.body, inner(own)));
        return false;
      }
      case 'WhileStatement': case 'DoWhileStatement': loop(countFrom(node, scope), place(node, scope), () => runStatement(node.body, inner(scope))); return false;
      default: return false;
    }
  }

  /** A loop that can stop before its end, because its body says `break` or `return`. */
  function leavesEarly(node, isOwn = true) {
    if (Array.isArray(node)) return node.some((item) => leavesEarly(item, isOwn));
    if (!node?.type || isFunction(node)) return false;
    if (node.type === 'ReturnStatement' || (node.type === 'BreakStatement' && (isOwn || node.label))) return true;
    const isOuter = isOwn && !/^(?:For|While|DoWhile|Switch)/.test(node.type); // a `break` in there leaves that one
    return ['body', 'consequent', 'alternate', 'block', 'handler', 'finalizer', 'cases'].some((key) => leavesEarly(node[key], isOuter));
  }

  /** How often `for (let i = 0; i < rows.length; i += 100)` goes round. With a fixed number and a way out, it tries again until something works. */
  function countFrom(node, scope) {
    const test = unwrap(node.test), isComparison = test?.type === 'BinaryExpression' && /^(?:[<>]=?|!==?)$/.test(test.operator);
    const sides = (isComparison ? [test.right, test.left] : test ? [test] : []).map((side) => evaluate(side, scope));
    const value = sides.find((side) => side.of) || (isComparison && sides.find((side) => side.kind === 'number' && side.value > 0));
    const size = value?.of || (value ? { fixed: value.value, ...(leavesEarly(node.body) ? { tries: true } : {}) } : null);
    if (!size) return node.type === 'ForStatement' ? { unknown: true } : { repeats: true };
    const by = node.update?.type === 'AssignmentExpression' ? evaluate(node.update.right, scope) : null;
    return by?.kind === 'number' && by.value > 1 ? { ...size, per: by.value } : size;
  }

  // --- Entry points ---

  /**
   * The names a function can see around it. Routes are often registered inside a function that receives the
   * database, so its parameters take the values it is called with, where those can be found.
   */
  function scopeInside(path, functions, callersOf) {
    let scope = moduleScope(path);
    for (const node of functions) {
      const own = { vars: new Map(), up: scope, path, level: 0, frame: { returns: [] }, self: scope.self };
      const lazy = (pattern, value) => { for (const name of bindingNames(pattern)) own.vars.set(name, { lazy: () => { const made = { ...own, vars: new Map(), up: own }; bind(pattern, value(), made); return made.vars.get(name) || unknown({ names: [name] }); } }); };
      node.params.forEach((param, i) => lazy(param.type === 'TSParameterProperty' ? param.parameter : param, () => quietly(() => injected(param, path)) || callersOf?.(path, node)?.[i] || unknown()));
      for (const statement of node.body?.body || []) {
        if (statement.type === 'VariableDeclaration') for (const item of statement.declarations) lazy(item.id, () => (item.init ? evaluate(item.init, own) : NONE));
        else if (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') own.vars.set(statement.id.name, declaration(statement, own));
      }
      scope = own;
    }
    return scope;
  }

  /** Follows some functions one after the other, as a request would, and returns what they send to the database. */
  function follow(functions, args = [], self) {
    run = { steps: [], plan: [], loops: [], maybe: 0, trail: [], visited: new Set(), unread: [], partial: false };
    calls = 0; depth = 0;
    active.clear();
    const { plan } = run;
    for (const fn of functions) settleDeep(callFunction(fn, args, self), {});
    const { steps, visited, unread, partial } = run;
    run = null;
    return { plan, steps, visited, unread, partial };
  }

  return { follow, scopeInside, construct, member, exportedValue, moduleValue, moduleScope, isFunctionValue, native,
    evaluate: (node, scope) => { calls = 0; return quietly(() => evaluate(node, scope)); } };
}
