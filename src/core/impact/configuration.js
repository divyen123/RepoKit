import { reachOf } from './trace.js';

// Run in the trace worker on demand. Only return identifiers and locations, never definitions, snippets or values.
export function configurationLinks(index, ids) {
  return ids.flatMap((id) => {
    const target = index.targets.get(id);
    if (target?.kind !== 'env') return [];
    const uses = target.uses.filter(({ unit }) => !unit.test).map(({ unit, line }) => ({ path: unit.path, line }));
    const { kept } = reachOf(index, target);
    const routes = [], screens = new Set();
    for (const unit of kept) {
      if (unit.test) continue;
      if (unit.fullPath) routes.push({ path: unit.path, line: unit.line, name: unit.fullPath });
      if (index.scanned.get(unit.path)?.screen) screens.add(unit.path);
    }
    return [{ key: target.label, uses, routes, screens: [...screens] }];
  });
}
