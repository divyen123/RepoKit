// Only send source locations and route names from the shared trace worker.
export function projectEndpoints(index) {
  const endpoints = new Map(), linked = new Set();
  function endpoint(name) {
    if (!endpoints.has(name)) endpoints.set(name, { name, handlers: [], consumers: [], screens: new Set() });
    return endpoints.get(name);
  }
  function consume(row, { unit, line }) {
    if (unit.test) return;
    row.consumers.push({ path: unit.path, line });
    linked.add(unit.path + ':' + line);
    const seen = new Set([unit]);
    for (const current of seen) {
      if (current.test) continue;
      if (index.scanned.get(current.path)?.screen) row.screens.add(current.path);
      else for (const use of index.dependents.get(current) || []) if (seen.size < 250) seen.add(use.unit);
    }
  }
  for (const unit of index.units) {
    if (!unit.fullPath || unit.test) continue;
    const row = endpoint(unit.fullPath);
    row.handlers.push({ path: unit.path, line: unit.line });
    for (const caller of index.callers.get(unit) || []) consume(row, caller);
  }
  for (const unit of index.units) for (const call of unit.calls) {
    if (unit.test || !call.method || linked.has(unit.path + ':' + call.line) || !call.path.startsWith('/')) continue;
    consume(endpoint(call.method + ' ' + call.path.split(/[?#]/)[0]), { unit, line: call.line });
  }
  return [...endpoints.values()].map((row) => ({ ...row, screens: [...row.screens] }));
}
