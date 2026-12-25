import { isCall, isMember, lastName, routeOf, ROUTER } from '../impact/scan.js';
import { literal } from '../repository/sourceAnalysis.js';
import { databaseName, FACTORY, GIVES_CLIENT, httpPackage, packageInfo, SETUP } from './packages.js';
import { describe, lineOf, openFile, SAME, whole } from './source.js';

// Connects the files of a project: which function a call runs, who calls a function, and which calls go to a
// database or an outside service. It starts from the imports and exports that Change Impact already read.

const KEPT_OPEN = 6_000_000; // characters of source. A larger project opens files again when they are needed.
const DEPTH = 12;
const VAGUE = /^(?:client|connection|conn|session|instance|api|model|data|result|res|user|item)$/;
const TOOL = /^#!|\bprocess\.(?:argv|exit|exitCode|stdin)\b/;
const BOUNDARY = /\b(?:componentDidCatch|getDerivedStateFromError|errorElement)\b|['"]react-error-boundary['"]/;
const isScript = (path) => /\.[cm]?[jt]sx?$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
const plus = (stands, members) => ({ ...stands, members: [...stands.members, ...members] });
const push = (map, key, value) => { if (map.has(key)) map.get(key).push(value); else map.set(key, [value]); };

export function createProject(index) {
  const { scanned, contents, exported } = index;
  const facts = new Map(), trees = new Map(), providers = new Map(), uses = new Map(), parts = new Map(), names = new Map(), decorated = new Map();
  let held = 0;

  function open(path) {
    const known = trees.get(path);
    if (known) { trees.delete(path); trees.set(path, known); return known; }
    const file = openFile(path, contents.get(path));
    trees.set(path, file);
    held += file.content.length;
    for (const [old, { content }] of trees) {
      if (held <= KEPT_OPEN || old === path) break;
      trees.delete(old);
      held -= content.length;
    }
    return file;
  }

  /** Where an imported name is declared, and what it stands for there. */
  function imported(path, { import: name, members }, kind = 'tops') {
    const source = scanned.get(path)?.imports.get(name);
    if (!source?.from || source.from.startsWith('npm:')) return null;
    let unit = null, rest = members;
    if (source.name !== '*') unit = exported(source.from, source.name);
    else if (members.length && (unit = exported(source.from, members[0]))) rest = members.slice(1);
    else unit = exported(source.from, 'default');
    const known = unit && facts.get(unit.path)?.[kind];
    if (!known) return null;
    const keys = [unit.name, ...(unit.member ? [unit.member] : []), ...rest];
    for (let n = keys.length; n > 0; n--) {
      const found = known.get(keys.slice(0, n).join('.'));
      if (found) return kind === 'tops' ? { path: unit.path, target: plus(found, keys.slice(n)) } : { path: unit.path, found };
    }
    return null;
  }

  /** The project's function that a call runs. */
  function resolve(path, stands, depth = 0) {
    if (!stands || depth > DEPTH) return null;
    if (stands.fn !== undefined) return stands.members.length ? null : { path, fn: stands.fn };
    // `fastify.decorate('authenticate', check)` makes `check` available as `fastify.authenticate`.
    if (!stands.import && stands.members.length && decorated.has(stands.members.at(-1))) return decorated.get(stands.members.at(-1));
    const next = stands.import ? imported(path, stands) : stands.result ? handedBack(path, stands, depth + 1) : null;
    return next && resolve(next.path, next.target, depth + 1);
  }

  /** The call that first made a value: `useSave().mutate` leads to the `useMutation(…)` inside `useSave`. */
  function origin(path, stands, depth = 0) {
    if (!stands || depth > DEPTH || !(stands.import || stands.result)) return null;
    const from = stands.import ? imported(path, stands) : handedBack(path, stands, depth + 1);
    if (from) return origin(from.path, from.target, depth + 1);
    return stands.result ? `${path}:${stands.call}` : null;
  }

  /** What a call gives back: part of the object its function returns, or of the context it reads. */
  function handedBack(path, { result, call, members, made }, depth) {
    // `new OrderRepo().all` is a method of a class from another file.
    const method = made && result?.import && members.length ? imported(path, plus(result, members)) : null;
    if (method) return method;
    const from = resolve(path, result, depth);
    if (from) {
      const { gives, returns } = facts.get(from.path).functions[from.fn], named = gives?.get(members[0]);
      if (named) return { path: from.path, target: plus(named, members.slice(1)) };
      return returns && !gives ? { path: from.path, target: plus(returns, members) } : null;
    }
    const reads = result?.import && /^use(?:Context)?$/.test(result.members.at(-1) || scanned.get(path).imports.get(result.import)?.name || '');
    if (!reads) return null;
    for (const { path: file, gives } of providers.get(origin(path, facts.get(path).calls.get(call)?.args[0])) || []) {
      const named = gives.get(members[0]);
      if (named) return { path: file, target: plus(named, members.slice(1)) };
    }
    return null;
  }

  /** The npm package behind a value: the import itself, or a client `made` with it, such as `new Pool()`. */
  function packageOf(path, stands, depth = 0) {
    if (!stands || depth > DEPTH) return null;
    if (stands.import) {
      const source = scanned.get(path).imports.get(stands.import);
      if (source?.from?.startsWith('npm:')) return { name: source.from.slice(4), export: source.name === '*' ? 'default' : source.name, members: stands.members, made: null };
      const found = imported(path, stands);
      return found && packageOf(found.path, found.target, depth + 1);
    }
    if (!stands.result) return null;
    const base = packageOf(path, stands.result, depth + 1);
    if (!base) { const given = handedBack(path, stands, depth + 1); return given && packageOf(given.path, given.target, depth + 1); }
    const method = base.members.at(-1) || base.export, info = packageInfo(base.name);
    const client = base.made ? stands.made || FACTORY.test(method) || GIVES_CLIENT.test(method)
      : info ? info.makes.test(method) : httpPackage(base.name) && /^(?:create|extend|instance)$/.test(method);
    return client ? { ...base, members: stands.members, made: base.made || { path, call: stands.call } } : null;
  }

  function partFor(pack, depth = 0) {
    const info = packageInfo(pack.name), { made } = pack;
    if (!info) return null;
    const creation = made && facts.get(made.path).calls.get(made.call);
    // `drizzle(pool)` talks to the same database as the pool.
    if (creation && !info.name) for (const arg of creation.args) { const inner = depth < 3 && packageOf(made.path, arg); if (inner?.made && packageInfo(inner.name)) return partFor(inner, depth + 1); }
    const name = info.name || databaseName(pack.name === '@prisma/client' ? prismaSchema : made ? contents.get(made.path) : '') || databaseName(manifests) || 'Database';
    const id = `${name}${info.shared || info.kind === 'service' || !made ? '' : `@${made.path}`}`;
    if (!parts.has(id)) parts.set(id, { id, kind: info.kind, name, path: made?.path || '', line: creation?.line || 0, hands: Boolean(info.hands), sync: Boolean(info.sync), cache: Boolean(info.cache) });
    return parts.get(id);
  }

  /** A client handed in as a parameter, such as `{ db }`, is known by its name. */
  function partByName(path, stands) {
    for (const name of [stands.name, ...stands.members.slice(0, -1)]) {
      const known = names.get(name);
      if (!known) continue;
      if (known.has(path)) return known.get(path);
      const all = new Set(known.values());
      if (all.size === 1 && !VAGUE.test(name)) return [...all][0];
    }
    return null;
  }

  /** The database or service that a call goes to, if it goes to one. */
  function partOf(path, call, depth = 0) {
    const { target: stands } = call, method = stands.members.at(-1);
    if (depth > 3) return null;
    if (!method || typeof method !== 'string') {
      const pack = packageOf(path, stands), info = pack && packageInfo(pack.name);
      if (!info || call.made) return null;
      return pack.made || info.direct || info.calls?.test(pack.export) ? partFor(pack) : null;
    }
    if (SETUP.test(method) || FACTORY.test(method)) return null;
    const pack = packageOf(path, { ...stands, members: stands.members.slice(0, -1) }), info = pack && packageInfo(pack.name);
    if (info) return pack.made || (info.direct && !info.makes.test(method)) || info.calls?.test(method) ? partFor(pack) : null;
    if (pack || stands.import || stands.fn !== undefined) return null;
    const around = stands.param !== undefined && stands.position === 0 && facts.get(path).functions[stands.param].givenTo;
    const outer = around && facts.get(path).calls.get(around.call);
    if (outer && /transaction|^(?:begin|batch|task|tx)$/i.test(outer.target.members.at(-1) || '')) return partOf(path, outer, depth + 1);
    return stands.param !== undefined || stands.self || stands.global || stands.unknown ? partByName(path, stands) : null;
  }

  const manifests = [...contents].filter(([path]) => /(?:^|\/)package\.json$/.test(path)).map(([, content]) => content).join('\n');
  const prismaSchema = [...contents].filter(([path]) => path.endsWith('.prisma')).map(([, content]) => content).join('\n');
  for (const [path, { test, source }] of scanned) {
    if (test || source || !isScript(path)) continue;
    try { facts.set(path, describe(open(path))); } catch { /* A file that cannot be read has no links. */ }
  }
  for (const [path, file] of facts) for (const { context, gives } of file.providers) {
    const key = origin(path, context);
    if (key) push(providers, key, { path, gives });
  }
  for (const [path, file] of facts) for (const { i, target, args } of file.calls.values()) {
    if (target.members.at(-1) !== 'decorate' || !args[1]) continue;
    const name = literal(open(path).calls[i].arguments[0]), to = resolve(path, args[1]);
    if (name && to) decorated.set(name, to);
  }
  for (const [path, file] of facts) {
    for (const [kind, list] of [['call', file.calls.values()], ['ref', file.refs], ['element', file.elements]]) for (const { i, fn, target } of list) {
      const to = resolve(path, target);
      if (to) push(uses, `${to.path}#${to.fn}`, { path, fn, [kind]: i });
    }
    for (const { name, target } of [...file.vars, ...[...file.tops].map(([key, stands]) => ({ name: key, target: stands }))]) {
      const pack = packageOf(path, target), part = pack && !pack.members.length && (pack.made || packageInfo(pack.name)?.direct) && partFor(pack);
      if (part) { if (!names.has(name)) names.set(name, new Map()); names.get(name).set(path, part); }
    }
  }

  const routes = new Map();
  for (const unit of index.units) {
    if (!unit.route || unit.test) continue;
    const handler = unit.kind === 'route' ? null : facts.get(unit.path)?.tops.get(unit.name);
    routes.set(handler ? `${unit.path}#${handler.fn}` : `${unit.path}:${unit.line} ${unit.name}`, unit);
  }

  /** Routes in a file from a line on, and in the files it mounts. */
  function routesUnder(path, line = 0, seen = new Set()) {
    if (seen.has(path) || !scanned.has(path)) return [];
    seen.add(path);
    const { units, mounts, imports } = scanned.get(path);
    return [...units.filter((u) => u.kind === 'route' && u.line >= line), ...mounts.flatMap((m) => routesUnder(m.from || imports.get(m.name)?.from, 0, seen))];
  }

  /** The routes that run a function, given the place where it is written or handed over. */
  function routesAt(path, start) {
    let node = whole(start), last = true;
    for (;;) {
      const { parent, slot } = node;
      if (slot === 'elements') { last &&= parent.elements.at(-1) === node; node = whole(parent); }
      else if (parent?.type === 'ObjectProperty' && slot === 'value') { last &&= lastName(parent.key) === 'handler'; node = whole(parent.parent); }
      else if (slot === 'properties') { last &&= lastName(node.key) === 'handler'; node = whole(parent); }
      else if (slot !== 'arguments' || !isCall(parent)) return null;
      else if (SAME.test(lastName(parent.callee) || '')) node = whole(parent);
      else {
        const route = routeOf(parent), unit = route && routes.get(`${path}:${lineOf(parent)} ${route.method} ${route.path}`);
        if (unit) return { units: [unit], isHandler: last && parent.arguments.at(-1) === node };
        const hook = isMember(parent.callee) && /^(?:use|addHook)$/.test(lastName(parent.callee)) && ROUTER.test(lastName(parent.callee.object) || '');
        return hook ? { units: routesUnder(path, lineOf(parent)), isHandler: false } : null;
      }
    }
  }

  /** The version of a package in the nearest package.json that has it. */
  function versionOf(name, path) {
    for (let folder = path; folder;) {
      folder = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
      const found = contents.get(`${folder && `${folder}/`}package.json`)?.match(new RegExp(`"${name}"\\s*:\\s*"\\D*(\\d+)`));
      if (found) return Number(found[1]);
    }
    return 0;
  }

  /** What catches an error while a page is drawn: a Next.js error file beside or above it, or any error boundary. */
  function boundaryFor(path) {
    const inApp = path.match(/^(?:.*\/)?app\//)?.[0];
    if (inApp) {
      for (let folder = path.slice(0, path.lastIndexOf('/') + 1); folder.length >= inApp.length; folder = folder.replace(/[^/]+\/$/, '')) {
        const file = [...contents.keys()].find((p) => p.startsWith(folder) && /^(?:global-)?error\.[jt]sx?$/.test(p.slice(folder.length)));
        if (file) return { path: file, line: 1, to: 1 };
        if (folder === inApp) break;
      }
      if (/\/(?:page|layout|template)\.[jt]sx?$/.test(path)) return { path, line: 1, to: 1, builtIn: true };
    }
    const file = [...facts.keys()].find((p) => BOUNDARY.test(contents.get(p)));
    if (!file) return null;
    const text = contents.get(file), line = text.slice(0, text.search(BOUNDARY)).split('\n').length;
    return { path: file, line, to: line };
  }

  const contentOf = (path) => contents.get(path) || '';
  return { index, facts, parts, open, imported, resolve, origin, packageOf, partOf, routesAt, versionOf, boundaryFor, contentOf,
    usesOf: (path, fn) => uses.get(`${path}#${fn}`) || [],
    fileRoute: (path, fn) => routes.get(`${path}#${fn}`),
    textAt: (path, node) => contentOf(path).slice(node.start, node.end),
    isTool: (path) => !scanned.get(path)?.screen && !scanned.get(path)?.units.some((u) => u.route) && TOOL.test(contentOf(path)) && !/\.listen\(/.test(contentOf(path)) };
}
