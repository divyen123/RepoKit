import { createFollower } from './follow.js';
import { createProject } from './project.js';
import { createRequests } from './requests.js';
import { range } from './run.js';
import { nameOfFile, ORDER, SERVER } from './switchOff.js';

// The map of an app: its parts (databases, services, the server), its API routes and its screens, and what breaks
// when a part is switched off. The result is plain data without any source code.

const SWALLOWED = /^(?:empty|logged|replaced|quiet|unshown)$/;
const DRAWS = /\bdocument\s*\.\s*(?:querySelector|getElement|body|write)|\.innerHTML\b/;

export function buildOutageMap(index, onProgress = () => {}) {
  const project = createProject(index), follower = createFollower(project), requests = createRequests(project, follower);
  const { scanned } = index, { facts } = project;
  const parts = new Map(), routes = new Map(), found = [], direct = [], loose = new Map(), reached = new Map(), linesRead = new Set();

  /** Climbs from a function to whatever runs it, until `stop` finds something. */
  function climb({ path, fn }, kind, stop) {
    const key = `${kind}|${path}#${fn}`;
    if (reached.has(key)) return reached.get(key);
    const all = new Set(), seen = new Set(), pending = [[path, fn]];
    while (pending.length) {
      const [at, i] = pending.pop();
      if (seen.has(`${at}#${i}`)) continue;
      seen.add(`${at}#${i}`);
      const hits = stop(at, i);
      if (hits) { for (const hit of hits) all.add(hit); continue; }
      if (i < 0) continue;
      pending.push([at, facts.get(at).functions[i].owner]);
      for (const use of project.usesOf(at, i)) pending.push([use.path, use.fn]);
    }
    reached.set(key, [...all]);
    return reached.get(key);
  }

  const routesOf = (at) => climb(at, 'route', (path, i) => {
    if (i < 0) return null;
    const own = project.fileRoute(path, i);
    if (own) return [own];
    const file = project.open(path), here = project.routesAt(path, file.functions[i]);
    const named = project.usesOf(path, i).filter((use) => use.ref !== undefined).map((use) => project.routesAt(use.path, project.open(use.path).refs[use.ref]));
    const units = [here, ...named].flatMap((place) => place?.units || []);
    return units.length ? units : null;
  });

  /** The files that draw something and run this code. A store or helper that is only imported counts for its users. */
  function screensOf(at) {
    const isScreen = (path) => (scanned.get(path)?.screen ? [path] : null), screens = climb(at, 'screen', isScreen);
    if (screens.length || project.isTool(at.path)) return screens.length ? screens : [at.path];
    const line = facts.get(at.path)?.functions[at.fn]?.line || 1;
    const start = scanned.get(at.path).units.filter((u) => u.line <= line && !u.parent && u.name).at(-1);
    const seen = new Set([start]), files = new Set(), pending = start ? [start] : [];
    while (pending.length) for (const { unit } of index.dependents.get(pending.pop()) || []) {
      if (seen.has(unit) || unit.test) continue;
      seen.add(unit);
      if (isScreen(unit.path)) files.add(unit.path); else pending.push(unit);
    }
    // Without a framework, the file that changes the page is the screen.
    return files.size ? [...files] : climb(at, 'page', (path) => (DRAWS.test(project.contentOf(path)) ? [path] : null));
  }

  const idOf = (unit) => `${unit.path}:${unit.line} ${unit.fullPath}`;
  function routeFor(unit) {
    const id = idOf(unit), [method, address] = unit.fullPath.split(' ');
    if (!routes.has(id)) routes.set(id, { id, method, address, path: unit.path, line: unit.line, breaks: {} });
    return routes.get(id);
  }
  /** A failure that a screen's own code swallows belongs to that screen, not to others that call it. */
  const plain = ({ verdict, why, name, path, line, to, builtIn }, at) => ({ verdict, why, name, path, line, to, builtIn,
    screens: SWALLOWED.test(why) && scanned.get(path)?.screen ? [path] : screensOf(at) });
  const visible = (ends) => {
    const all = ends.filter((end) => end.verdict).map((end) => plain(end, end.at)).filter((end) => end.screens.length);
    return [...new Map(all.map((end) => [`${end.verdict}${end.why}${end.path}:${end.line}${end.screens}`, end])).values()];
  };

  function addFailure(part, path, call, ends) {
    const id = part.id;
    parts.set(id, part);
    for (const end of ends) {
      let how = end.how || end.answer;
      if (how === 'hidden' && end.isFresh && part.cache) how = 'works'; // It got its data elsewhere.
      for (const unit of how ? (end.route ? [end.route] : routesOf(end.at)) : []) {
        const { breaks } = routeFor(unit), before = breaks[id];
        if (before && ORDER.indexOf(before.how) >= ORDER.indexOf(how)) continue;
        // A handler that hides the failure is what to look at. For a clear error it is the call that failed.
        const { why, path: file, line, to } = end.note || end;
        breaks[id] = { how, status: end.status || null, why: how === 'reply' ? '' : end.why || why, path: file, line, to, call: { path, line: call.line } };
      }
    }
    const shown = visible(ends);
    if (shown.length) direct.push({ part: id, path, line: call.line, ends: shown });
    else if (!ends.some((end) => end.how || end.answer)) loose.set(id, [...(loose.get(id) || []), { path, line: call.line }]);
  }

  function markRead(path, call) {
    const { line, to } = range(path, project.open(path).calls[call.i]);
    for (let at = line; at <= to; at++) linesRead.add(`${path}:${at}`);
  }

  const files = [...facts];
  files.forEach(([path, { calls }], at) => {
    for (const call of calls.values()) {
      const part = project.partOf(path, call);
      if (part) { addFailure(part, path, call, requests.endsOfPart(path, call, part)); continue; }
      const request = requests.read(path, call);
      if (!request) continue;
      const { how, service, label } = request;
      if (service) {
        addFailure({ id: service, kind: 'service', name: service }, path, call, ['silence', 'reply'].flatMap((mode) => requests.endsOf(path, call, how, mode)));
        markRead(path, call);
      } else found.push({ path, call, how, label, routes: request.routes });
    }
    if (at % 20 === 0) onProgress(at + 1, files.length);
  });
  for (const { unit } of requests.routes) routeFor(unit);

  const list = [];
  for (const { path, call, how, label, routes: units } of found) {
    const needed = new Set(['gateway', 'silence', ...units.flatMap((unit) => Object.values(routeFor(unit).breaks).map((b) => (b.how === 'crash' ? 'silence' : b.how))).filter((mode) => mode === 'reply' || mode === 'soft')]);
    const ends = Object.fromEntries([...needed].map((mode) => [mode, visible(requests.endsOf(path, call, how, mode))]));
    if (!Object.values(ends).some((e) => e.length)) continue;
    markRead(path, call);
    const title = units.length === 1 ? units[0].fullPath : label.replaceAll(':x', '…');
    list.push({ id: `${path}:${call.line}:${call.i}`, path, line: call.line, label: title, routes: units.length ? units.map(idOf) : [outside(title)], screens: screensOf({ path, fn: call.fn }), ends });
  }
  addUnread(list);

  /** A request to a server whose code is not in this project. */
  function outside(label) {
    const [method, address] = label.split(' '), id = `outside ${label}`;
    if (!routes.has(id)) routes.set(id, { id, method, address, path: '', line: 0, breaks: {} });
    return id;
  }

  /** Requests in Vue and Svelte files, or with addresses that could not be read, are on the map as "not sure". */
  function addUnread(all) {
    const linked = new Set(all.flatMap((request) => request.routes));
    for (const [unit, callers] of index.callers) for (const { unit: caller, line } of callers) {
      const { path } = caller, isComponent = /\.(?:vue|svelte)$/.test(path), id = idOf(unit);
      if (caller.test || unit.test || linesRead.has(`${path}:${line}`) || !(isComponent || (!linked.has(id) && scanned.get(path)?.screen))) continue;
      const end = { verdict: 'unsure', why: isComponent ? 'component' : 'address', path, line, to: line, screens: [path] };
      all.push({ id: `${path}:${line}:${id}`, path, line, label: unit.fullPath, routes: [id], screens: [path], ends: Object.fromEntries(['gateway', 'silence', 'reply', 'soft'].map((mode) => [mode, [end]])) });
    }
  }

  const drawn = new Set([...list.flatMap((r) => [...r.screens, ...Object.values(r.ends).flat().flatMap((end) => end.screens)]), ...direct.flatMap((d) => d.ends.flatMap((end) => end.screens))]);
  const linked = new Set([...[...routes.values()].flatMap(({ breaks }) => Object.keys(breaks)), ...direct.map(({ part }) => part)]);
  const isTwice = (name, all) => all.filter((other) => other === name).length > 1;
  const names = [...parts.values()].map((part) => part.name), titles = [...drawn].map(nameOfFile);
  return {
    parts: [...(routes.size ? [{ id: SERVER, kind: 'server', name: 'The server', path: '', line: 0, detail: '', isLinked: true, loose: [] }] : []),
      ...[...parts.values()].map(({ id, kind, name, path = '', line = 0 }) => ({ id, kind, name, path, line, detail: isTwice(name, names) ? nameOfFile(path) : '', isLinked: linked.has(id), loose: loose.get(id) || [] }))],
    routes: [...routes.values()],
    requests: list,
    direct,
    screens: [...drawn].sort().map((path) => ({ id: path, name: isTwice(nameOfFile(path), titles) ? path.split('/').slice(-2).join('/') : nameOfFile(path), kind: project.isTool(path) ? 'tool' : 'screen' })),
  };
}
