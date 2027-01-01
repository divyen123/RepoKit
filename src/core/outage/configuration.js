import { screensOf, switchOff } from './switchOff.js';

export function configurationImpact(map, links, overrides = new Map()) {
  const services = new Set(), paths = new Set(), routeIds = new Set();
  const keys = links.map((link) => {
    const parts = map.parts.filter((part) => {
      if (part.kind === 'server') return false;
      if (overrides.has(link.key)) return overrides.get(link.key) === part.id;
      return part.id === link.key || link.uses.some((use) => use.path === part.path && use.line === part.line);
    });
    const known = new Set(parts.map((part) => part.id));
    for (const id of known) services.add(id);
    for (const path of link.screens) paths.add(path);
    for (const route of map.routes) {
      if (Object.keys(route.breaks).some((id) => known.has(id)) ||
        link.routes.some((use) => use.path === route.path && use.name === route.method + ' ' + route.address)) routeIds.add(route.id);
    }
    return { key: link.key, uses: link.uses, services: parts.map((p) => p.name) };
  });
  for (const request of map.requests) {
    if (request.routes.some((id) => routeIds.has(id))) for (const screen of screensOf(request)) paths.add(screen);
  }
  const disabled = map.parts.filter((part) => part.isLinked && services.has(part.id)).map((part) => part.id);
  const state = switchOff(map, disabled);
  const screens = [];
  for (const { id, name } of map.screens) {
    const verdict = state.screens.get(id)?.state;
    if (paths.has(id) || (verdict && verdict !== 'fine')) screens.push({ name, path: id, verdict: verdict === 'fine' ? 'check' : verdict });
    paths.delete(id);
  }
  for (const path of paths) screens.push({ name: path.split('/').at(-1), path, verdict: 'check' });
  const routes = map.routes.filter(({ id }) => routeIds.has(id)).map(({ id, method, address, path, line }) => ({
    name: method + ' ' + address, path, line, outcome: state.routes.get(id)?.how || 'check',
  }));
  return { keys, disabled, routes, screens };
}
