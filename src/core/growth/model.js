import { buildTraceIndex, matchesRoute } from '../impact/trace.js';
import { readTables } from './definitions.js';
import { createEntryFinder } from './entries.js';
import { createInterpreter } from './interpret.js';
import { prune, stepsIn, tablesOf } from './plan.js';
import { createProject } from './project.js';
import { searchKind } from './sql.js';
import { columnOf } from './tables.js';

// Puts the pieces together: reads a project's tables, follows every route, and returns a plain object with
// each query the routes can send. It holds names, paths and line numbers, never file contents.

const SYSTEM = /^(?:information_schema|pg_catalog|mysql|sys|performance_schema)\.|^pg_|^sqlite_/i;

/** A query against the database's own catalogue says nothing about the project's tables. */
function isSystem(query) {
  return query.relations.length > 0 && query.relations.every((item) => (item.query ? isSystem(item.query) : !item.table || SYSTEM.test(item.table)));
}

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

/** What a search needs depends on the database behind it. */
function settleSearch(leaf, dialect) {
  const kind = searchKind(leaf.how);
  if (kind === 'entries' && dialect === 'mongodb') leaf.op = 'eq'; // an ordinary index there lists every entry of a list
  if (kind === 'words' && dialect !== 'postgres') leaf.sure = true; // the others refuse to search words without an index for it
}

/** Gives tables and columns the names of their definitions, so `Invoices` and `invoices` are one table. */
function settleNames(query, tables, outer = []) {
  for (const item of query.relations) {
    if (item.table) item.table = tables.find(item.table)?.id || item.table;
    if (item.query) settleNames(item.query, tables, outer);
  }
  const around = [...query.relations, ...outer];
  const rename = (part) => {
    if (!part?.column) return;
    const owner = part.key ? around.find((item) => same(item.key, part.key) || same(item.table, part.key)) : around.find((item) => columnOf(tables.tables.get(item.table), part.column));
    if (part.op === 'search' && !owner && around.some((item) => same(item.table, part.column) || same(item.key, part.column))) { Object.assign(part, { key: part.column, column: null }); return; } // posts_fts MATCH ?
    part.column = columnOf(tables.tables.get(owner?.table), part.column) || part.column;
  };
  (function visit(nodes) {
    for (const node of nodes) {
      if (!node) continue;
      visit(node.all || node.any || (node.not ? [node.not] : []));
      if (node.op) { rename(node); rename(node.to); }
      if (node.op === 'search') settleSearch(node, tables.dialect);
      for (const inner of [node.exists, node.sub, node.query]) if (inner) settleNames(inner, tables, around);
    }
  })(query.filter);
  for (const part of [...query.order, ...(query.group || []), ...(query.each || []), query.aggregate]) rename(part);
  for (const item of query.subs) settleNames(item.query, tables, around);
}

const parameters = (route) => (route.path.match(/[:*]/g) || []).length;

/** A request helper often adds the start of every path itself, so `/orders` can be the route `/api/orders`. The one with the least in front wins. */
function endingWith(call, routes) {
  const length = call.path.split('/').filter(Boolean).length, found = [];
  for (const route of length ? routes : []) {
    const parts = route.path.split('/').filter(Boolean), start = parts.length - length;
    if (start > 0 && !parts.slice(0, start + 1).some((part) => /^[:*]/.test(part)) && matchesRoute(call, { method: route.method, path: `/${parts.slice(start).join('/')}` })) found.push({ route, start });
  }
  const least = Math.min(...found.map(({ start }) => start));
  return found.filter(({ start }) => start === least).map(({ route }) => route);
}

/** Adds the files that call each route. `/products/search` also fits `/products/:id`, so the closest match wins. */
function linkCallers(routes, units) {
  const open = routes.filter((route) => route.kind === 'route');
  for (const unit of units) for (const { path, method, line, isOpen } of unit.test ? [] : unit.calls) {
    const others = open.filter((route) => route.file !== unit.path), exact = others.filter((route) => matchesRoute({ path, method }, route));
    const fits = exact.length || !isOpen ? exact : endingWith({ path, method }, others), fewest = Math.min(...fits.map(parameters));
    for (const { callers, ...route } of fits) if (parameters(route) === fewest && !callers.some((caller) => caller.path === unit.path)) callers.push({ path: unit.path, line });
  }
}

/** Many routes send the same query, such as the one behind a login check. When they share it, the answer stays small and is worked out once. */
function shareQueries(routes) {
  const known = new Map(), written = (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? String(value) : value);
  for (const step of routes.flatMap((route) => route.steps)) {
    const text = `${step.path}:${step.line} ${step.style} ${JSON.stringify(step.query, written)}`;
    if (!known.has(text)) known.set(text, step.query);
    step.query = known.get(text);
  }
}

export function buildGrowthModel(files, onProgress = () => {}) {
  const index = buildTraceIndex(files, (done, total) => onProgress(done, total * 1.5));
  index.byFile = new Map();
  for (const unit of index.units) if (unit.route && !unit.test) index.byFile.set(unit.path, [...(index.byFile.get(unit.path) || []), unit]);
  const project = createProject(index.contents, index.scanned);
  const tables = readTables(project, (path) => index.scanned.get(path)?.test);
  const interpreter = createInterpreter({ project, tables }), finder = createEntryFinder({ project, index, interpreter });
  const routes = [], unread = new Map(), visited = new Set(), setup = new Set();

  function add(entry, id) {
    const functions = entry.functions(), found = interpreter.follow(functions, typeof entry.args === 'function' ? entry.args() : entry.args);
    const planned = new Set(stepsIn(found.plan)), steps = found.steps.filter((step) => planned.has(step.id) && !isSystem(step.query));
    for (const step of steps) settleNames(step.query, tables);
    const kept = new Set(steps.map((step) => step.id)), lost = new Map(found.unread.map(({ path, line }) => [`${path}:${line}`, { path, line }]));
    for (const [key, at] of lost) unread.set(key, at);
    return { route: { id, kind: entry.kind, method: entry.method, path: entry.path, file: entry.file, line: entry.line, callers: [], followed: functions.length > 0, partial: found.partial, unread: [...lost.values()], steps, plan: prune(found.plan, kept) }, visited: found.visited };
  }

  const entries = finder.findEntries();
  entries.forEach((entry, i) => {
    const { route, visited: seen } = add(entry, `r${i}`);
    for (const node of seen) visited.add(node);
    for (const node of entry.owners || []) setup.add(node); // it only registers routes, so it is not a job
    routes.push(route);
    if (i % 10 === 0) onProgress(files.length + (i / entries.length) * files.length * 0.5, files.length * 1.5);
  });

  // What is left: functions that send queries, but that no route above was seen to call.
  const others = finder.findOthers([...tables.tables.values()].map((table) => table.path)).filter((entry) => !visited.has(entry.node) && !setup.has(entry.node))
    .map((entry, i) => ({ entry, ...add(entry, `f${i}`) })).filter(({ route, visited: seen }) => route.steps.length && ![...seen].some((node) => setup.has(node)));
  const inside = new Set(others.flatMap(({ entry, visited: seen }) => [...seen].filter((node) => node !== entry.node)));
  routes.push(...others.filter(({ entry }) => !inside.has(entry.node)).map(({ route }) => route));

  linkCallers(routes, index.units);
  shareQueries(routes);

  const used = new Set([...new Set(routes.flatMap((route) => route.steps.map((step) => step.query)))].flatMap((query) => [...tablesOf(query)]).filter((id) => !SYSTEM.test(id)));

  const plainTable = (table) => ({ id: table.id, name: table.name, path: table.path, line: table.line, style: table.style, known: true, columns: [...table.columns.values()].map(({ name, type, values, line }) => ({ name, type, values, line })),
    props: [...table.props].filter(([prop, column]) => prop !== column), indexes: table.indexes, foreignKeys: table.foreignKeys, symbol: table.symbol || null, model: table.model || null });
  const known = [...tables.tables.values()].map(plainTable);
  const missing = [...used].filter((id) => !tables.tables.has(id)).map((id) => ({ id, name: id.split('.').at(-1), path: null, line: null, style: null, known: false, columns: [], props: [], indexes: [], foreignKeys: [], symbol: null, model: null }));
  onProgress(files.length * 1.5, files.length * 1.5);
  return { dialect: tables.dialect, tables: [...known, ...missing].map((table) => ({ ...table, used: used.has(table.id) })), routes, unread: [...unread.values()], files: index.scanned.size };
}
