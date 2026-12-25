import { literal, nameOf } from '../repository/sourceAnalysis.js';
import { isCall, isFunction, isMember, keyName, lastName, lineOf, memberName, properties, unwrap } from './ast.js';
import { valueFrom } from './validators.js';
import { NONE, object, unknown } from './values.js';

// Finds every place where a request comes in: API routes, pages that load rows while they render, server
// actions, NestJS controllers, tRPC procedures and GraphQL resolvers. Each one is a list of functions to follow.

const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all']);
const ROUTER_NAME = /^(?:app|router|server|fastify|instance|\w*router)$/i;
const ROUTER_MAKERS = /^(?:Router|express|Hono|OpenAPIHono|Elysia|KoaRouter|fastify|Fastify|polka)$/;
const HOOKS = ['onRequest', 'preParsing', 'preValidation', 'preHandler', 'handler'];
const NEST_VERBS = /^(?:Get|Post|Put|Patch|Delete|Options|Head|All)$/;
const WORTH_READING = /\.(?:get|post|put|patch|delete|all|route)\s*\(|@(?:Controller|Resolver)\b|["']use server["']|rocedure|\b(?:Query|Mutation)\s*:/;
const DATABASE = /^npm:(?:pg|pg-promise|postgres|mysql2?|mariadb|better-sqlite3|sqlite3?|mongodb|mongoose|sequelize|sequelize-typescript|typeorm|knex|kysely|drizzle-orm|@prisma\/client|@supabase\/.+|@neondatabase\/serverless|@vercel\/postgres|@libsql\/client|@planetscale\/database|slonik|@nestjs\/(?:typeorm|mongoose|sequelize))$/;
/** Code that is handed a database instead of importing one. */
const DIRECT = /\b(?:db|pool|knex|trx|prisma|supabase|database|conn|connection)\s*\.\s*(?:query|execute|select|insert|update|delete|from|prepare|collection|raw|\w+\.find)|\b\$queryRaw/;
const HTTP = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
/** Files that change or fill a database by hand, not for a visitor. */
const BY_HAND = /(?:^|\/)(?:migrations?|seeds?|seeders?|scripts?|fixtures?|examples?|docs?|e2e|cypress|playwright|storybook)\/|(?:^|\/)(?:seed|migrate|migration)[\w.-]*\.[cm]?[jt]s$/i;
const isClass = (node) => node?.type === 'ClassDeclaration' || node?.type === 'ClassExpression';
const SKIPPED = new Set(['loc', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'tokens', 'errors']);

/** Visits every node with the functions and classes around it, from the outside in. */
function visitWithOwners(program, visit) {
  (function step(node, owners) {
    visit(node, owners);
    const inside = isFunction(node) || isClass(node) ? [...owners, node] : owners;
    for (const key in node) {
      const value = node[key];
      if (!value || typeof value !== 'object' || SKIPPED.has(key)) continue;
      if (Array.isArray(value)) { for (const item of value) if (item?.type) step(item, inside); } else if (value.type) step(value, inside);
    }
  })(program, []);
}

/** `/users/[id]` and `/users/$id` both become `/users/:id`. Folders that only group files are dropped. */
function pathFrom(text) {
  const parts = text.split('/').filter((part) => part && !/^\(.*\)$|^@|^index$|^_index$/.test(part))
    .map((part) => part.replace(/^\[\[?\.\.\.(\w+)\]?\]$/, '*$1').replace(/^\[(\w+)\]$/, ':$1').replace(/^\$(\w+)$/, ':$1').replace(/^\$$/, '*'));
  return `/${parts.join('/')}`;
}

export function createEntryFinder({ project, index, interpreter }) {
  const { evaluate, scopeInside, moduleValue, exportedValue, construct } = interpreter;
  const request = (name) => unknown({ request: true, names: [name] });
  const callSites = new Map(), mounted = new Map();

  /** Every file that knows a function declared here, with the name it has there. */
  function usersOf(path, fn) {
    const name = [...project.declared(path)].find(([, node]) => node === fn || unwrap(node.init) === fn)?.[0];
    if (!name) return [];
    const others = [...index.scanned].flatMap(([other, facts]) => (facts.test ? [] : [...facts.imports].filter(([, from]) => { const found = from.from && project.exported(from.from, from.name); return found?.path === path && found.name === name; }).map(([local]) => [other, local])));
    return [[path, name], ...others].filter(([file, local]) => project.contents.get(file)?.includes(local));
  }

  /** What the function around some routes is called with: `registerRoutes(app, { db })` or `app.register(routes, options)`. */
  function callersOf(path, fn, depth = 0) {
    if (callSites.has(fn)) return callSites.get(fn);
    callSites.set(fn, null);
    for (const [file, local] of depth > 3 ? [] : usersOf(path, fn)) {
      let found = null;
      visitWithOwners(project.program(file) || { type: 'None' }, (node, owners) => {
        if (found || !isCall(node) || owners.includes(fn)) return;
        const isPlugin = isMember(node.callee) && memberName(node.callee) === 'register' && nameOf(node.arguments[0]) === local;
        if (nameOf(node.callee) === local || isPlugin) found = { args: isPlugin ? [node.callee.object, node.arguments[1]] : node.arguments, owners };
      });
      if (!found) continue;
      const scope = scopeInside(file, found.owners, (at, owner) => callersOf(at, owner, depth + 1));
      callSites.set(fn, found.args.map((arg) => (arg ? evaluate(arg, scope) : NONE)));
      break;
    }
    return callSites.get(fn);
  }
  const scopeAt = (path, owners) => scopeInside(path, owners, callersOf);

  /** Where the routes that a function makes are mounted, as in `app.use('/users', createUserRoutes(db))`. */
  function mountOf(path, fn) {
    if (mounted.has(fn)) return mounted.get(fn);
    mounted.set(fn, null);
    for (const [file, local] of usersOf(path, fn)) {
      const made = new Set(), isMade = (node) => isCall(unwrap(node)) && nameOf(unwrap(node).callee) === local;
      visitWithOwners(project.program(file) || { type: 'None' }, (node, owners) => {
        if (node.type === 'VariableDeclarator' && isMade(node.init)) made.add(nameOf(node.id));
        if (mounted.get(fn) || !isCall(node) || !isMember(node.callee) || !/^(?:use|route)$/.test(memberName(node.callee))) return;
        const prefix = literal(node.arguments[0]);
        if (prefix?.startsWith('/') && node.arguments.slice(1).some((arg) => isMade(arg) || made.has(nameOf(arg)))) mounted.set(fn, { prefix, path: file, owners });
      });
    }
    return mounted.get(fn);
  }
  /** The path in front of the routes of a function, or null when nothing mounts what it makes. */
  function prefixAround(path, owners, depth = 0) {
    const mount = depth < 5 ? owners.map((owner) => mountOf(path, owner)).find(Boolean) : null;
    return mount ? (prefixAround(mount.path, mount.owners, depth + 1) ?? prefixOf(mount.path)) + mount.prefix.replace(/\/$/, '') : null;
  }

  /** The functions inside a route's arguments, in the order a request passes them. */
  function functionsIn(value) {
    if (value?.kind === 'function') return [value];
    if (value?.kind === 'list') return (value.items || []).flatMap(functionsIn);
    return value?.kind === 'object' ? HOOKS.flatMap((name) => functionsIn(value.props.get(name))) : [];
  }

  // --- API routes that are registered with a call ---

  /**
   * The router at the start of a chain, such as `app` in `app.use(auth).get(…)` or the call in `new Hono().get(…)`,
   * with the prefix it was made with and the path of a `.route('/users')` on the way.
   */
  function routerOf(node, { routers, groups }, owners) {
    let at = unwrap(node), prefix = '', url = null;
    for (; at && !ROUTER_MAKERS.test(lastName(at.callee) || '') && isCall(at) && isMember(at.callee); at = unwrap(at.callee.object)) {
      const name = memberName(at.callee), text = literal(at.arguments[0]);
      if (name === 'basePath' && text) prefix = text + prefix;
      if (name === 'route' && at.arguments.length === 1 && url === null) url = text;
    }
    const isMade = ROUTER_MAKERS.test(lastName(at?.callee) || ''), name = isMade ? null : lastName(at), known = routers.get(isMade ? at : name);
    if (isMade) prefix = (literal(properties(at.arguments?.[0]).get('prefix')) || '') + prefix;
    // Inside `app.group('/users', (group) => …)` the name belongs to the group.
    const group = name ? groups.get(owners.findLast((owner) => isFunction(owner) && owner.params.some((param) => nameOf(param) === name))) : undefined;
    return { key: known?.key ?? (isMade ? at : name), prefix: (isMade ? '' : group ?? known?.prefix ?? '') + prefix, url, isRouter: isMade || Boolean(known) || group !== undefined || ROUTER_NAME.test(name || '') };
  }

  function readRoutes(path, program) {
    const units = (index.byFile.get(path) || []).filter((unit) => unit.kind === 'route'), found = [], shared = [], known = { routers: new Map(), groups: new Map() };
    visitWithOwners(program, (node, owners) => {
      if (node.type === 'VariableDeclarator' && node.init && node.id.type === 'Identifier') { // const users = new Hono().use(auth)
        const made = routerOf(node.init, known, owners);
        if (typeof made.key === 'object' && made.key) for (const key of [made.key, node.id.name]) known.routers.set(key, { key: node.id.name, prefix: made.prefix });
      }
      if (!isCall(node) || !isMember(node.callee)) return;
      const verb = memberName(node.callee), args = node.arguments, at = node.callee.property.start;
      if (!VERBS.has(verb) && !['use', 'addHook', 'route', 'group', 'register'].includes(verb)) return;
      const { key: owner, prefix, url: chained, isRouter } = routerOf(node.callee.object, known, owners);
      if (verb === 'group' || verb === 'register') { // Elysia, and a Fastify plugin written in place
        const inside = args.find(isFunction), at = verb === 'group' ? literal(args[0]) : literal(properties(args[1]).get('prefix'));
        if (inside && at) known.groups.set(inside, prefix + at);
        return;
      }
      if (verb === 'use' || verb === 'addHook') { shared.push({ owner, at, args, around: owners.at(-1) }); return; }
      if (verb === 'route') {
        const options = properties(args[0]), url = literal(options.get('url') || options.get('path')), method = literal(options.get('method'));
        if (url && method) found.push({ method: method.toUpperCase(), path: url, prefix, node, at, owners, owner, handlers: args });
        return;
      }
      const url = chained ?? literal(args[0]), handlers = chained === null ? args.slice(1) : args;
      if (url?.startsWith('/') && handlers.length && isRouter) found.push({ method: verb.toUpperCase(), path: url, prefix, node, at, owners, owner, handlers });
    });
    return found.sort((a, b) => a.at - b.at).map((route) => {
      const line = lineOf(route.node.callee.property), unit = units.find((item) => [line, lineOf(route.node)].includes(item.line) && item.route.method === route.method && item.route.path === route.path);
      const around = prefixAround(path, route.owners);
      const [method, ...rest] = ((!route.prefix && around === null && unit?.fullPath) || `${route.method} ${around ?? prefixOf(path)}${route.prefix || ''}${route.path}`.replace(/(.)\/$/, '$1')).split(' ');
      return { kind: 'route', method, path: rest.join(' ') || '/', file: path, line, unit, owners: route.owners, args: [request('request'), request('reply'), unknown({ names: ['next'] })], functions: () => {
        const scope = scopeAt(path, route.owners);
        const before = shared.filter((item) => item.owner === route.owner && item.around === route.owners.at(-1) && item.at < route.at)
          .flatMap((item) => (literal(item.args[0])?.startsWith('/') && !route.path.startsWith(literal(item.args[0])) ? [] : item.args));
        return [...before, ...route.handlers].flatMap((arg) => functionsIn(evaluate(arg, scope)));
      } };
    });
  }

  /** The path a router is mounted at, for routers whose name the shared scanner does not recognise. */
  function prefixOf(path, seen = new Set()) {
    if (seen.has(path)) return '';
    seen.add(path);
    for (const [file, facts] of index.scanned) for (const mount of facts.mounts) {
      const from = mount.from || facts.imports.get(mount.name)?.from;
      if (from === path && file !== path) return prefixOf(file, seen) + mount.prefix.replace(/\/$/, '');
    }
    return '';
  }

  // --- Routes, pages and actions that are found by their file ---

  function readFile(path) {
    const facts = index.scanned.get(path), program = project.program(path), found = [];
    const directive = (text) => program?.directives?.some((item) => item.value.value === text);
    const add = (kind, method, at, name, more = {}) => {
      const place = project.exported(path, name);
      if (!place || place.external) return;
      const node = project.declared(place.path).get(place.name), unit = index.byFile.get(path)?.find((item) => item.route && item.route.method === method);
      found.push({ kind, method, path: at, file: path, line: place.path === path ? lineOf(node) : 1, unit, args: [request('request'), unknown({ request: true, names: ['context'] })],
        functions: () => { const value = exportedValue(path, name); return more.each ? [...(value?.props?.values() || [])].filter((item) => item.kind === 'function') : functionsIn(value); }, ...more });
    };
    for (const unit of index.byFile.get(path) || []) {
      if (!unit.route || unit.kind === 'route') continue;
      const name = [...facts.exports].find(([key, entry]) => entry.local === unit.name && (HTTP.test(key) || key === 'default'))?.[0];
      if (name) add('route', unit.route.method, unit.fullPath?.split(' ')[1] || unit.route.path, name);
    }
    // `export { handler as GET, handler as POST }` gives one function two methods, and the scanner keeps the last.
    if (found.length && /(?:route|\+server)\.[jt]sx?$/.test(path)) for (const name of facts.exports.keys()) if (HTTP.test(name) && !found.some((entry) => entry.method === name)) add('route', name, found[0].path, name);

    const page = path.match(/(?:^|\/)app\/(.*\/)?page\.[jt]sx?$/), oldPage = path.match(/(?:^|\/)pages\/(?!api\/)(.+)\.[jt]sx?$/);
    if (page && !directive('use client')) add('page', 'PAGE', pathFrom(page[1] || ''), 'default');
    if (oldPage) for (const name of ['getServerSideProps', 'getStaticProps', 'getInitialProps']) if (facts.exports.has(name)) add('page', 'PAGE', pathFrom(oldPage[1]), name);
    const remix = path.match(/(?:^|\/)app\/routes\/(.+?)(?:\/route)?\.[jt]sx?$/);
    if (remix) for (const [name, method] of [['loader', 'PAGE'], ['action', 'ACTION']]) if (facts.exports.has(name)) add(method.toLowerCase(), method, pathFrom(remix[1].replace(/\./g, '/').split('/').filter((part) => !/^_/.test(part)).join('/')), name);
    const svelte = path.match(/(?:^|\/)routes\/(.*\/)?\+(?:page|layout)\.server\.[jt]s$/);
    if (svelte) { if (facts.exports.has('load')) add('page', 'PAGE', pathFrom(svelte[1] || ''), 'load'); if (facts.exports.has('actions')) add('action', 'ACTION', pathFrom(svelte[1] || ''), 'actions', { each: true }); }
    const nitro = path.match(/(?:^|\/)server\/(api|routes)\/(.+?)(?:\.(get|post|put|patch|delete))?\.[jt]s$/);
    if (nitro && /EventHandler\s*[(<]/.test(project.contents.get(path))) add('route', (nitro[3] || 'all').toUpperCase(), pathFrom(`${nitro[1] === 'api' ? 'api/' : ''}${nitro[2]}`), 'default');
    if (directive('use server')) for (const name of facts.exports.keys()) add('action', 'ACTION', `${name}()`, name);
    return found;
  }

  // --- Frameworks that mark functions with a decorator, a builder or a key ---

  const markOf = (node, pattern) => (node.decorators || []).map((item) => unwrap(item.expression)).find((mark) => pattern.test(lastName(isCall(mark) ? mark.callee : mark) || ''));
  const markText = (mark) => (isCall(mark) ? literal(mark.arguments[0]) ?? literal(properties(mark.arguments[0]).get('path')) : null) || '';

  function readMarked(path, program) {
    const found = [];
    visitWithOwners(program, (node, owners) => {
      const controller = isClass(node) && markOf(node, /^(?:Controller|Resolver)$/);
      if (controller) {
        const isResolver = lastName(controller.callee || controller) === 'Resolver', prefix = isResolver ? '' : markText(controller);
        for (const method of node.body.body) {
          const mark = isFunction(method) && markOf(method, isResolver ? /^(?:Query|Mutation|ResolveField|Subscription)$/ : NEST_VERBS);
          if (!mark) continue;
          const verb = lastName(isCall(mark) ? mark.callee : mark), name = keyName(method);
          found.push({ kind: isResolver ? 'resolver' : 'route', method: verb.toUpperCase(), path: isResolver ? name : `/${prefix}/${markText(mark)}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1'), file: path, line: lineOf(method), args: method.params.map(() => request('input')),
            functions: () => { const self = construct({ kind: 'class', node, scope: scopeAt(path, owners), path, name: node.id?.name }, []); return functionsIn(interpreter.member(self, name)); } });
        }
      }
      if (isFunction(node) && node.body?.directives?.some((item) => item.value.value === 'use server')) {
        found.push({ kind: 'action', method: 'ACTION', path: `${node.id?.name || nameInside(program, node) || 'action'}()`, file: path, line: lineOf(node), args: [request('input')], functions: () => functionsIn(evaluate(node, scopeAt(path, owners))) });
      }
      if (node.type !== 'ObjectProperty') return;
      const call = unwrap(node.value);
      if (isCall(call) && isMember(call.callee) && /^(?:query|mutation|subscription)$/.test(memberName(call.callee) || '') && call.arguments.length) {
        let chain = call.callee.object, input = null, isProcedure = false;
        for (; chain; chain = isCall(chain) ? chain.callee : isMember(chain) ? chain.object : null) {
          if (isCall(chain) && isMember(chain.callee) && memberName(chain.callee) === 'input') input = chain.arguments[0];
          if (/procedure/i.test(lastName(chain) || '')) isProcedure = true;
        }
        if (!isProcedure) return;
        const router = nameInside(program, node)?.replace(/(?:Router|Routes)$/, '');
        found.push({ kind: 'procedure', method: memberName(call.callee).toUpperCase(), path: [router, keyName(node)].filter(Boolean).join('.'), file: path, line: lineOf(node), functions: () => functionsIn(evaluate(call.arguments[0], scopeAt(path, owners))),
          args: () => [object([['ctx', unknown({ names: ['ctx'] })], ['input', input ? valueFrom(evaluate(input, scopeAt(path, owners))) : request('input')]])] });
      } else if (/^(?:Query|Mutation)$/.test(keyName(node) || '') && call?.type === 'ObjectExpression') {
        for (const [name, field] of properties(call)) {
          found.push({ kind: 'resolver', method: keyName(node).toUpperCase(), path: name, file: path, line: lineOf(field), args: [unknown({ names: ['parent'] }), request('args'), unknown({ names: ['ctx'] })],
            functions: () => functionsIn(evaluate(field, scopeAt(path, owners))) });
        }
      }
    });
    return found;
  }

  /** The top-level name whose code holds a node. */
  function nameInside(program, node) {
    for (const statement of program.body) {
      if (node.start < statement.start || node.end > statement.end) continue;
      const inner = statement.declaration || statement;
      return inner.id?.name || nameOf(inner.declarations?.find((item) => node.start >= item.start && node.end <= item.end)?.id);
    }
    return null;
  }

  function findEntries() {
    const found = [];
    for (const [path, facts] of index.scanned) {
      if (facts.test || facts.source || !project.contents.has(path)) continue;
      const isKnownPlace = (index.byFile.get(path) || []).some((unit) => unit.route) || /(?:^|\/)(?:app|pages|routes|server)\//.test(path);
      const isWorthIt = WORTH_READING.test(project.contents.get(path));
      if (!isKnownPlace && !isWorthIt) continue;
      const program = project.program(path);
      if (!program) continue;
      found.push(...readFile(path));
      if (isWorthIt) found.push(...readRoutes(path, program), ...readMarked(path, program));
    }
    const seen = new Set();
    return found.filter((entry) => { const key = `${entry.method} ${entry.path} ${entry.file} ${entry.line}`; return !seen.has(key) && seen.add(key); });
  }

  /** Files that use a database package or a table, and every file that builds on one of those. */
  function nearDatabase(tablePaths) {
    const near = new Set(tablePaths), usedBy = new Map();
    for (const [path, facts] of index.scanned) {
      if (facts.test || facts.source) continue;
      if (DIRECT.test(project.contents.get(path) || '')) near.add(path);
      for (const { from } of facts.imports.values()) {
        if (DATABASE.test(from || '')) near.add(path);
        else if (from) usedBy.set(from, [...(usedBy.get(from) || []), path]);
      }
    }
    for (const path of near) for (const user of usedBy.get(path) || []) near.add(user);
    return near;
  }

  /** Functions that no request was seen to reach, such as jobs. Methods get an instance of their class. */
  function findOthers(tablePaths) {
    const found = [], near = nearDatabase(tablePaths);
    for (const [path, facts] of index.scanned) {
      // A screen counts only when it asks the database itself, as pages built on Supabase do.
      if (!near.has(path) || BY_HAND.test(path) || (facts.screen && !/supabase/i.test(project.contents.get(path)))) continue;
      for (const [name, node] of project.declared(path)) {
        const inner = isClass(node) ? node : unwrap(node.init) || node;
        const add = (fn, label, functions) => found.push({ kind: 'function', method: 'FUNCTION', path: `${label}()`, file: path, line: lineOf(fn), node: fn, args: [], functions });
        if (isFunction(inner)) add(inner, name === 'default' ? path.split('/').at(-1).replace(/\.\w+$/, '') : name, () => functionsIn(moduleValue(path, name)));
        else if (isClass(inner)) for (const method of inner.body.body) {
          if (isFunction(method) && method.kind === 'method' && keyName(method)) add(method, `${name}.${keyName(method)}`, () => { const cls = moduleValue(path, name); return functionsIn(interpreter.member(method.static ? cls : construct(cls, []), keyName(method))); });
        }
      }
    }
    return found;
  }

  return { findEntries, findOthers };
}
