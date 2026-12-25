import { TRACE_KINDS } from './kinds.js';
import { camelCase, isDistinctive } from './names.js';
import { noteEnv, scanFiles } from './scan.js';
import { collectEnvKeys, collectTables, columnUses, mentions } from './targets.js';

export const NAMED = 2, WHOLE = 1;
const MAX_DEPTH = 6;

function createResolver(scanned) {
  function exported(path, name, seen = new Set()) {
    const facts = scanned.get(path), key = `${path}\0${name}`;
    if (!facts || seen.has(key)) return null;
    seen.add(key);
    const entry = facts.exports.get(name);
    if (entry?.local) {
      const unit = facts.names.get(entry.local);
      if (unit) return (entry.member && unit.members?.get(entry.member)) || unit;
      const imported = facts.imports.get(entry.local);
      return imported ? exported(imported.from, imported.name, seen) : null;
    }
    if (entry) return exported(entry.from, entry.name, seen);
    for (const star of facts.stars) {
      const unit = name === 'default' ? null : exported(star, name, seen);
      if (unit) return unit;
    }
    return null;
  }
  /** What a name used in a unit refers to: a helper beside it, a declaration in its file, or an import. */
  function named(facts, unit, name, members) {
    for (let owner = unit.parent; owner; owner = owner.parent) if (owner.inner?.has(name)) return [owner.inner.get(name)];
    if (facts.names.has(name)) return [facts.names.get(name)];
    const imported = facts.imports.get(name);
    if (!imported) return [];
    if (imported.name !== '*') return [exported(imported.from, imported.name)];
    const found = (members || []).map((member) => exported(imported.from, member)).filter(Boolean);
    return found.length ? found : [exported(imported.from, 'default')];
  }
  /** A lazy import uses the default export; a worker runs the file itself. */
  function loaded(unit, load) {
    const facts = scanned.get(load.from);
    if (!facts) return [];
    if (load.effect) return [facts.units[0]];
    const names = [...facts.exports.keys()], main = exported(load.from, 'default');
    const used = names.filter((name) => name !== 'default' && unit.props.has(name)).map((name) => exported(load.from, name));
    return used.length ? used : main ? [main] : names.length ? names.map((name) => exported(load.from, name)) : [facts.units[0]];
  }
  return { named, loaded, exported };
}

function push(map, key, value) {
  if (map.has(key)) map.get(key).push(value); else map.set(key, [value]);
}

/** Who uses which unit, in both directions. Uses of a table are kept apart: only some columns matter. */
function linkUnits(scanned) {
  const { named, loaded } = createResolver(scanned);
  const dependents = new Map(), dependencies = new Map(), tableRefs = new Map();
  function connect(unit, used, name, line, members) {
    if (!used || used === unit || used.parent === unit) return;
    if (used.table) { push(tableRefs, used, { unit, name, line }); return; }
    // `env.API_KEY`, where `env` is a checked copy of the environment from another file.
    if (used.environment) for (const key of members) if (/^[A-Z][A-Z\d_]*$/.test(key)) noteEnv(unit, key, unit.pairs.get(`${name}.${key}`));
    const hits = used.members ? members.filter((member) => used.members.has(member)) : [];
    for (const target of hits.length ? hits.map((member) => used.members.get(member)) : [used]) {
      if (target === unit) continue;
      const full = hits.length ? `${name}.${target.member}` : name;
      push(dependents, target, { unit, name: full, line: unit.pairs.get(full) ?? line });
      push(dependencies, unit, target);
    }
  }
  for (const facts of scanned.values()) {
    for (const unit of facts.units) {
      const members = new Map();
      for (const pair of unit.pairs.keys()) { const at = pair.lastIndexOf('.'); push(members, pair.slice(0, at), pair.slice(at + 1)); }
      for (const [name, line] of unit.refs) {
        for (const used of named(facts, unit, name, members.get(name))) connect(unit, used, name, line, members.get(name) || []);
      }
      for (const load of unit.loads) for (const used of loaded(unit, load)) connect(unit, used, used?.name || 'this file', load.line, []);
      if (unit.member && !unit.parent.table) { push(dependents, unit, { unit: unit.parent, name: unit.member, line: unit.line }); push(dependencies, unit.parent, unit); }
    }
  }
  return { dependents, dependencies, tableRefs };
}

/** Types and schemas built from a table, such as `typeof users.$inferSelect`, carry its columns too. */
function indexTableUsers(tables, scanned, { dependents, tableRefs }) {
  const byTable = new Map(), byUnit = new Map();
  for (const table of tables.values()) {
    const users = new Map(), queue = table.units.flatMap((unit) => tableRefs.get(unit) || []);
    if (table.models.size) {
      for (const facts of scanned.values()) for (const unit of facts.units) for (const [name, line] of unit.refs) {
        const imported = facts.imports.get(name);
        if (imported?.from === 'npm:@prisma/client' && table.models.has(imported.name)) queue.push({ unit, name, line });
      }
    }
    const visited = new Set();
    for (let i = 0; i < queue.length; i++) {
      const { unit, name } = queue[i];
      const carrier = unit.kind === 'type' || (!unit.kind && unit.name && !unit.parent && !unit.pairs.has(`${name}.${unit.name}`) && !unit.whole.size);
      const user = users.get(unit) || { names: new Set(), whole: 0, stop: carrier || Boolean(unit.parent?.table) };
      user.names.add(name);
      user.whole ||= unit.whole.get(name) || 0;
      users.set(unit, user);
      if (carrier && !visited.has(unit)) { visited.add(unit); queue.push(...(dependents.get(unit) || [])); }
    }
    byTable.set(table, users);
    for (const unit of users.keys()) push(byUnit, unit, table);
  }
  return { forTable: (table) => byTable.get(table), byUnit };
}

/** Routes under a mounted router answer at the mount path plus their own path. */
function mountPrefixes(scanned) {
  const { named } = createResolver(scanned), mounted = new Map();
  for (const [path, facts] of scanned) {
    if (facts.test) continue;
    for (const mount of facts.mounts) {
      const from = mount.from || named(facts, { parent: null }, mount.name, [])[0]?.path || facts.imports.get(mount.name)?.from;
      if (from && from !== path) push(mounted, from, { path, prefix: mount.prefix.replace(/\/$/, '') });
    }
  }
  return function prefixes(path, seen = new Set()) {
    if (!mounted.has(path) || seen.has(path)) return [''];
    return mounted.get(path).flatMap((m) => prefixes(m.path, new Set([...seen, path])).map((outer) => outer + m.prefix));
  };
}

const isParameter = (segment) => segment.startsWith(':') || segment.startsWith('{');

export function matchesRoute(call, route) {
  if (call.method && route.method !== 'ALL' && call.method !== route.method) return false;
  const expected = route.path.split('/').filter(Boolean), actual = call.path.split('/').filter(Boolean);
  for (let i = 0; i < expected.length; i++) {
    if (expected[i].startsWith('*')) return true;
    if (i >= actual.length) return false;
    if (isParameter(expected[i])) continue;
    // `/users${query}` reads as "users:x": an inserted value at the end can be a query string.
    if (expected[i] !== actual[i] && !(i === actual.length - 1 && actual[i].replace(/(?::x)+$/, '') === expected[i])) return false;
  }
  return actual.length === expected.length;
}

/** Finds the routes that answer a request. */
function indexRoutes(scanned) {
  const prefixes = mountPrefixes(scanned), routes = new Map();
  for (const [path, facts] of scanned) {
    if (facts.test) continue;
    for (const unit of facts.units) {
      if (!unit.route) continue;
      for (const prefix of prefixes(path)) {
        const route = { method: unit.route.method, path: (prefix + unit.route.path).replace(/(.)\/$/, '$1') || '/' };
        push(routes, route.path.split('/').filter(Boolean).length, { unit, route });
        if (!unit.fullPath) unit.fullPath = `${route.method} ${route.path}`;
      }
    }
  }
  const all = [...routes.values()].flat(), wildcards = all.filter(({ route }) => /\*/.test(route.path));
  const routesFor = (call) => [...(routes.get(call.path.split('/').filter(Boolean).length) || []), ...wildcards]
    .filter(({ route }) => matchesRoute(call, route)).map(({ unit }) => unit);
  /** A client often adds the start of every path itself, so `/orders` can be the route `/api/orders`. */
  function endingWith(call) {
    const parts = call.path.split('/').filter(Boolean), found = [];
    for (const { unit, route } of all) {
      const segments = route.path.split('/').filter(Boolean), start = segments.length - parts.length;
      if (start < 1 || segments.slice(0, start + 1).some((s) => isParameter(s) || s.startsWith('*'))) continue;
      if (matchesRoute(call, { method: route.method, path: `/${segments.slice(start).join('/')}` })) found.push({ unit, start });
    }
    const shortest = Math.min(...found.map((f) => f.start));
    return found.filter((f) => f.start === shortest).map((f) => f.unit);
  }
  return { routesFor, endingWith };
}

function linkRequests(scanned, { routesFor, endingWith }) {
  const callers = new Map();
  for (const facts of scanned.values()) {
    for (const unit of facts.units) {
      for (const call of unit.calls) {
        const exact = routesFor(call);
        for (const handler of exact.length || !call.isOpen ? exact : endingWith(call)) if (handler !== unit) push(callers, handler, { unit, line: call.line });
      }
    }
  }
  return callers;
}

export function buildTraceIndex(files, onProgress = () => {}) {
  const scanned = scanFiles(files, onProgress), facts = [...scanned.values()], units = facts.flatMap((f) => f.units);
  const contents = new Map(files.filter((f) => scanned.get(f.path)?.source !== 'env').map((f) => [f.path, f.content]));
  const links = linkUnits(scanned), tables = collectTables(scanned, contents), routes = indexRoutes(scanned);
  const tableUsers = indexTableUsers(tables, scanned, links);
  const { exported } = createResolver(scanned);
  /** The unit in another file that holds a text such as `COLUMNS`, or `columns.LIST` of `import * as columns`. */
  const textFrom = (unit, path) => {
    const [name, member] = path.split('.'), source = scanned.get(unit.path).imports.get(name);
    return source && (!member || source.name === '*') ? exported(source.from, member || source.name) : null;
  };
  const uses = columnUses(tables, { units, tableUsers, facts, textFrom });
  const targets = new Map();
  const add = (target) => targets.set(target.id, target);
  for (const table of tables.values()) {
    for (const column of table.columns.values()) {
      add({ id: `column:${table.id}.${column.name}`, kind: 'column', label: `${table.id}.${column.name}`, definitions: column.definitions,
        defines: `defines ${table.name}.${column.name}`, uses: uses.get(column),
        fields: [...new Set([...column.props, column.name, camelCase(column.name)])] });
    }
  }
  for (const { key, definitions, uses: found } of collectEnvKeys({ units, facts }).values()) {
    add({ id: `env:${key}`, kind: 'env', label: key, definitions, defines: `sets ${key}`, uses: found, fields: [] });
  }
  for (const { path, prompts } of facts) {
    for (const { name, line, unit, file } of prompts) {
      const readers = file ? units.filter((u) => u.kind !== 'text' && u.words.has(name)) : [];
      add({ id: `prompt:${path}:${line}:${name}`, kind: 'prompt', label: name, detail: file ? path : `${path}:${line}`, definitions: [{ path, line }],
        defines: 'holds this prompt', fields: [], source: unit,
        uses: readers.map((u) => ({ unit: u, line: u.words.get(name), text: `reads ${name}`, confidence: 'high' })) });
    }
  }
  return { contents, scanned, units, targets, ...links, routesFor: routes.routesFor, exported, callers: linkRequests(scanned, routes) };
}

const countFiles = (uses) => new Set(uses.filter((u) => !u.unit.test && !u.whole).map((u) => u.unit.path)).size;

/** Plain rows for the target list. No file contents and no values. */
export function listTargets(index) {
  return [...index.targets.values()].map((target) => {
    const starts = target.source ? index.dependents.get(target.source) || [] : [];
    return { id: target.id, kind: target.kind, label: target.label, detail: target.detail || '', defined: target.definitions.length, uses: countFiles([...target.uses, ...starts.filter((s) => s.unit.path !== target.source.path)]) };
  }).sort((a, b) => a.label.localeCompare(b.label) || a.detail.localeCompare(b.detail));
}

/** Finds a prompt from Prompt Manager in the code by its sentences, so small edits do not hide it. */
function findPromptText(index, texts) {
  const sentences = [...new Set(texts.join('\n').split(/\{\{[^}]*\}\}|\$\{[^}]*\}|[\n.!?]+/)
    .map((part) => part.match(/[\p{L}\p{N}]+/gu) || []).filter((words) => words.length >= 4).map((words) => words.join(' ')))];
  if (!sentences.length) return [];
  const gap = '(?:\\\\[nrt]|[^\\p{L}\\p{N}])+';
  const patterns = sentences.map((sentence) => new RegExp(sentence.split(' ').join(gap), 'iu'));
  const uses = [];
  for (const [path, facts] of index.scanned) {
    if (facts.source === 'env') continue;
    const content = index.contents.get(path), found = patterns.map((p) => content.search(p)).filter((at) => at >= 0);
    if (!found.length || found.length < patterns.length / 2) continue;
    const line = content.slice(0, Math.min(...found)).split('\n').length;
    const unit = facts.units.filter((u) => u.line <= line).sort((a, b) => b.line - a.line)[0] || facts.units[0];
    const all = found.length === patterns.length;
    uses.push({ unit, line, confidence: all ? 'high' : 'medium', text: all ? 'contains this prompt' : `contains ${found.length} of ${patterns.length} sentences of this prompt` });
  }
  return uses;
}

export function findTarget(index, request = {}) {
  if (request.id) {
    // A prompt's id holds its line, which moves when the file is edited.
    const moved = (id) => id.replace(/^(prompt:.*):\d+:/, '$1:');
    return index.targets.get(request.id) || (request.id.startsWith('prompt:') && [...index.targets.values()].find((t) => moved(t.id) === moved(request.id))) || null;
  }
  if (request.kind === 'env') return index.targets.get(`env:${request.key}`) || null;
  if (request.kind === 'column') {
    const schema = request.schema && request.schema !== 'public' ? `${request.schema}.` : '';
    return index.targets.get(`column:${schema}${request.table}.${request.column}`) || index.targets.get(`column:${request.table}.${request.column}`) || null;
  }
  if (request.kind !== 'prompt') return null;
  const uses = findPromptText(index, request.texts || []);
  return uses.length ? { id: request.name, kind: 'prompt', label: request.name, definitions: [], uses, fields: [] } : null;
}

/** Walks from the direct uses to whatever calls them, through functions, API routes and imports. */
function walkUses(index, target, depth) {
  const best = new Map(), buckets = Array.from({ length: depth + 1 }, () => []);
  const otherKey = (unit, name) => {
    const read = [...unit.pairs.keys()].filter((pair) => pair.startsWith(`${name}.`)).map((pair) => pair.slice(name.length + 1));
    return read.length > 0 && read.every((key) => /^[A-Z][A-Z\d_]*$/.test(key)) && !read.includes(target.label);
  };
  function reach(unit, entry) {
    const known = best.get(unit);
    if (known && (known.level > entry.level || (known.level === entry.level && known.cost <= entry.cost))) return;
    best.set(unit, entry);
    if (entry.cost <= depth) buckets[entry.cost].push(unit);
  }
  const starts = target.source ? [{ unit: target.source, line: target.definitions[0].line, text: target.defines, confidence: 'high', definition: true }] : [];
  for (const use of [...starts, ...target.uses]) {
    reach(use.unit, { cost: 1, level: use.whole ? WHOLE : NAMED, from: null, rows: true, line: use.line, text: use.text, confidence: use.confidence, stop: use.stop, definition: use.definition });
  }
  for (let cost = 1; cost <= depth; cost++) {
    for (let i = 0; i < buckets[cost].length; i++) {
      const unit = buckets[cost][i], entry = best.get(unit);
      if (entry.cost !== cost || entry.stop || unit.test) continue;
      const step = (next, line, text, link) => {
        const field = entry.level === WHOLE || link === 'api' ? mentions(next, target.fields) : null;
        const level = entry.level === NAMED || field ? NAMED : WHOLE;
        const nextCost = cost + (next.path === unit.path ? 0 : 1);
        if (nextCost > depth) return;
        reach(next, { cost: nextCost, level, from: unit, line, link, local: next.path === unit.path, rows: link === 'api' || (entry.rows && !isComponent(index, unit)),
          text: field ? `${text} and uses ${field.field}` : text, confidence: entry.level === WHOLE || entry.confidence !== 'high' ? 'medium' : 'high' });
      };
      for (const { unit: next, name, line } of index.dependents.get(unit) || []) {
        if (target.kind === 'env' && otherKey(next, name)) continue;
        step(next, line, next.path === unit.path ? entry.text : `uses ${name || 'this file'} from ${unit.path}`, 'code');
      }
      for (const { unit: next, line } of index.callers.get(unit) || []) step(next, line, `calls ${unit.fullPath}`, 'api');
    }
  }
  return best;
}

/** A component keeps the rows it loads, while a hook or helper hands them to its caller. */
function isComponent(index, unit) {
  return index.scanned.get(unit.path).screen && /^(?:[A-Z]|default$)/.test(unit.name);
}

/** Rows also travel down, as props or through a React context, to components that never call the API. */
function followRows(index, target, best, depth) {
  const fields = target.fields.filter(isDistinctive);
  if (!fields.length) return;
  const queue = [...best].filter(([unit, entry]) => entry.rows && isComponent(index, unit)).map(([unit, entry]) => ({ unit, entry, steps: 0 }));
  const visited = new Set(best.keys());
  for (let i = 0; i < queue.length; i++) {
    const { unit, entry, steps } = queue[i];
    if (steps >= 3 || entry.cost >= depth) continue;
    const contexts = unit.provides.flatMap((name) => (index.dependencies.get(unit) || []).filter((u) => u.name === name));
    const next = [...(index.dependencies.get(unit) || []).filter((u) => !contexts.includes(u)), ...contexts.flatMap((context) => (index.dependents.get(context) || []).map((d) => d.unit)),
      ...(entry.context ? (index.dependents.get(unit) || []).map((d) => d.unit) : [])];
    for (const receiver of next) {
      if (visited.has(receiver) || receiver.test || receiver.kind === 'text') continue;
      visited.add(receiver);
      const field = mentions(receiver, fields);
      const reached = { cost: entry.cost + (receiver.path === unit.path ? 0 : 1), level: field ? NAMED : WHOLE, from: unit, line: field?.line || receiver.line, stop: true,
        context: entry.context || contexts.length > 0, text: field ? `receives rows from ${unit.path} and uses ${field.field}` : `receives rows from ${unit.path}`, confidence: 'medium' };
      best.set(receiver, reached);
      queue.push({ unit: receiver, entry: reached, steps: steps + 1 });
    }
  }
}

/** Units that only pass rows along matter when something further on uses the column. */
function keepRelevant(best) {
  const kept = new Set();
  for (const [unit, entry] of best) {
    if (entry.level !== NAMED && entry.from) continue;
    for (let current = unit; current && !kept.has(current); current = best.get(current).from) kept.add(current);
  }
  return kept;
}

/** Every unit a target reaches, with the step that led there. `kept` leaves out the ones that only pass rows along. */
export function reachOf(index, target, depth = MAX_DEPTH) {
  const best = walkUses(index, target, depth);
  followRows(index, target, best, depth);
  return { best, kept: keepRelevant(best) };
}

function listLines(lines) {
  const shown = [...new Set(lines)].sort((a, b) => a - b).slice(0, 6);
  return shown.length === 1 ? `Line ${shown[0]}` : `Lines ${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

const RANK = { high: 0, medium: 1, low: 2 };

function describe({ entry, critical, definition }) {
  if (critical) return { priority: 'Critical', reason: 'Explicitly marked for critical review.' };
  if (definition) return { priority: 'High', reason: 'Defined here.' };
  if (entry.confidence === 'low') return { priority: 'Low', reason: 'Mentions it. This may be documentation or a coincidence.' };
  if (entry.level === WHOLE) return { priority: 'Low', reason: 'Passes it along without naming it.' };
  if (!entry.from) return { priority: 'High', reason: 'Uses it directly.' };
  if (entry.link === 'api') return { priority: 'High', reason: 'Depends on it through the API.' };
  return { priority: 'Medium', reason: entry.link === 'code' ? 'Depends on code that uses it.' : 'Receives it from another file.' };
}

const MAX_RELATED = 60;
/** A helper called from more places than this, such as one that sends every request, ties nothing together. */
const MAX_CALLERS = 5;
const tableOf = (target) => target.id.slice(0, target.id.lastIndexOf('.'));

/**
 * What else the same code works with: the functions that use this target, and whatever calls those
 * directly. Further away, everything is related to everything. Leaves out what says nothing, such as the
 * other columns of its own table.
 */
function relatedTargets(index, target, best, kept) {
  const near = new Map();
  for (const unit of kept) {
    const { cost, level, stop, from } = best.get(unit);
    if (cost === 2 && (index.dependents.get(from) || []).length > MAX_CALLERS) continue;
    if (!unit.test && unit.kind !== 'text' && !stop && level === NAMED && cost <= 2) near.set(unit, cost);
  }
  const found = [];
  for (const other of index.targets.values()) {
    if (target.kind === other.kind && (target.kind !== 'column' || tableOf(target) === tableOf(other))) continue;
    const readers = other.source ? index.dependents.get(other.source) || [] : [];
    const shared = [...other.uses.filter((use) => !use.whole && !use.stop && use.confidence !== 'low'), ...readers].map((use) => use.unit).filter((unit) => near.has(unit));
    if (!shared.length) continue;
    const unit = shared.reduce((a, b) => (near.get(b) < near.get(a) ? b : a));
    found.push({ id: other.id, kind: other.kind, label: other.label, path: unit.path, distance: near.get(unit) });
  }
  return found.sort((a, b) => a.distance - b.distance || a.label.localeCompare(b.label)).slice(0, MAX_RELATED);
}

export function traceTarget(index, analysis, request, options = {}) {
  const kind = TRACE_KINDS.find((k) => k.id === (request.kind || request.id?.split(':')[0])) || TRACE_KINDS[0];
  const target = findTarget(index, request);
  const name = request.name || target?.label || request.key || [request.table, request.column].filter(Boolean).join('.');
  if (!target) return { missing: true, kind: kind.id, name };
  const depth = Math.max(1, Math.min(MAX_DEPTH, Number(options.depth) || MAX_DEPTH));
  const limit = Math.min(1000, Math.max(25, Number(options.limit) || 1000));
  const label = `${kind.noun} ${name}`, critical = new Set(options.critical || []);
  const byPath = new Map(analysis.files.map((f) => [f.path, f]));
  const { best, kept } = reachOf(index, target, depth), files = new Map();
  for (const unit of kept) {
    if (options.includeTests === false && unit.test) continue;
    push(files, unit.path, { unit, entry: best.get(unit) });
  }
  const findings = [{ path: label, virtual: true, relationship: 'target', distance: 0, impactPath: [label], evidence: target.detail || '', test: false, screen: false,
    symbols: [], relatedSymbols: [], confidence: 'high', priority: 'High', reason: 'Selected target.' }];
  function finding(path, more) {
    const file = byPath.get(path);
    findings.push({ path, relationship: file?.test ? 'test' : 'dependent', test: Boolean(file?.test), screen: Boolean(index.scanned.get(path)?.screen && !file?.test),
      symbols: (file?.symbols || []).map((s) => s.name), relatedSymbols: [], ...more });
  }
  const defined = new Map();
  for (const { path, line } of target.definitions) push(defined, path, line);
  for (const [path, found] of files) {
    found.sort((a, b) => b.entry.level - a.entry.level || a.entry.cost - b.entry.cost || Number(Boolean(a.entry.local)) - Number(Boolean(b.entry.local)) || RANK[a.entry.confidence] - RANK[b.entry.confidence] || a.entry.line - b.entry.line);
    const { unit, entry } = found[0];
    const chain = [];
    for (let current = unit; current; current = best.get(current).from) if (chain.at(-1) !== current.path) chain.push(current.path);
    const impactPath = [label, ...chain.reverse()];
    const same = found.filter((f) => f.entry.text === entry.text && !f.entry.local === !entry.local);
    const definition = defined.get(path);
    const evidence = [definition && !entry.definition && `${listLines(definition)}: ${target.defines}.`, `${listLines(same.map((f) => f.entry.line))}: ${entry.text}.`].filter(Boolean).join(' ');
    finding(path, { distance: impactPath.length - 1, impactPath, evidence, line: entry.line, confidence: entry.confidence,
      relatedSymbols: [...new Set(found.map((f) => f.unit.route ? f.unit.fullPath : f.unit.name).filter(Boolean))].slice(0, 12),
      ...(definition ? { relationship: byPath.get(path)?.test ? 'test' : 'definition' } : {}), ...describe({ entry, critical: critical.has(path), definition: Boolean(definition) }) });
    defined.delete(path);
  }
  for (const [path, lines] of defined) {
    finding(path, { relationship: 'definition', distance: 1, impactPath: [label, path], evidence: `${listLines(lines)}: ${target.defines}.`, line: lines[0], confidence: 'high',
      ...describe({ critical: critical.has(path), definition: true }) });
  }
  if (options.includeTests !== false) {
    const listed = new Set(findings.map((f) => f.path));
    for (const direct of findings.filter((f) => f.distance === 1 && !f.test)) {
      for (const path of byPath.get(direct.path)?.relatedTests || []) {
        if (listed.has(path) || !byPath.get(path)?.test) continue;
        listed.add(path);
        finding(path, { distance: 2, impactPath: [label, direct.path, path], evidence: `Related test for ${direct.path}`, line: 0, confidence: 'low', priority: 'Low', reason: 'Related test for verification.' });
      }
    }
  }
  findings.sort((a, b) => a.distance - b.distance || a.path.localeCompare(b.path));
  const shown = findings.slice(0, limit), paths = new Set(shown.map((f) => f.path));
  const parsed = analysis.files.filter((f) => f.analysis === 'parsed').length;
  const others = shown.filter((f) => !f.virtual && !f.test);
  return { kind: kind.id, targetId: target.id, targets: [label], symbol: '', scenario: kind.id, guidance: kind.guidance, depth, limit, truncated: findings.length > limit, findings: shown,
    related: relatedTargets(index, target, best, kept),
    unresolved: (analysis.unresolved || []).filter((u) => paths.has(u.from)).map((u) => ({ path: u.from, source: u.source })),
    coverage: analysis.files.length ? Math.round(100 * parsed / analysis.files.length) : 0,
    metrics: { targets: 1, screens: others.filter((f) => f.screen).length, files: others.filter((f) => !f.screen).length, direct: others.filter((f) => f.distance === 1).length,
      indirect: others.filter((f) => f.distance > 1).length, tests: shown.filter((f) => f.test).length } };
}
