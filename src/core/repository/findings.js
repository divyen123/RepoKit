// Iterative strongly connected components avoid exhausting the call stack on large trees.
export function findCycles(paths, edges) {
  const out = new Map(paths.map((p) => [p, []]));
  const incoming = new Map(paths.map((p) => [p, []]));
  for (const { from, to } of edges) {
    out.get(from)?.push(to);
    incoming.get(to)?.push(from);
  }
  const visited = new Set(), order = [];
  for (const path of paths) {
    if (visited.has(path)) continue;
    visited.add(path);
    const stack = [[path, 0]];
    while (stack.length) {
      const top = stack.at(-1), neighbors = out.get(top[0]) || [];
      if (top[1] < neighbors.length) {
        const next = neighbors[top[1]++];
        if (!visited.has(next)) { visited.add(next); stack.push([next, 0]); }
      } else { order.push(top[0]); stack.pop(); }
    }
  }
  visited.clear();
  const cycles = [];
  for (const path of order.reverse()) {
    if (visited.has(path)) continue;
    const group = [], stack = [path];
    visited.add(path);
    while (stack.length) {
      const next = stack.pop();
      group.push(next);
      for (const neighbor of incoming.get(next) || []) if (!visited.has(neighbor)) {
        visited.add(neighbor); stack.push(neighbor);
      }
    }
    if (group.length > 1 || out.get(path)?.includes(path)) cycles.push(group.sort());
  }
  return cycles;
}

export function architectureFindings(files, cycles, unresolved) {
  const findings = [];
  for (const group of cycles) {
    findings.push({ type: 'Circular dependency', files: group, evidence: `${group.length} files form a strongly connected group.`, explanation: 'These files can reach one another through imports. Review the boundaries if changes are difficult to isolate.' });
  }
  for (const item of unresolved) findings.push({ type: 'Unresolved import', files: [item.from], evidence: item.source, explanation: 'No eligible file matched this import. It may require an unsupported alias or a file outside the loaded repository.' });
  for (const file of files) {
    if (file.sourceLines >= 400) findings.push({ type: 'Large source file', files: [file.path], evidence: `${file.sourceLines} nonblank source lines.`, explanation: 'Consider whether separate responsibilities would be easier to maintain.' });
    if (file.incoming.length === 0 && file.analysis === 'parsed' && !file.entry && file.classification !== 'Test') {
      findings.push({ type: 'Potentially unreferenced', files: [file.path], evidence: 'No incoming static imports detected.', explanation: 'This file may be loaded by convention, tooling or a dynamic reference. Check its role before drawing conclusions.' });
    }
    if (file.incoming.length + file.outgoing.length >= 12) {
      findings.push({ type: 'Highly connected module', files: [file.path], evidence: `${file.incoming.length} incoming and ${file.outgoing.length} outgoing dependencies.`, explanation: 'Changes here may affect several modules. Review its responsibilities and dependency boundaries.' });
    }
  }
  const byPath = new Map(files.map((f) => [f.path, f]));
  for (const file of files) {
    if (file.classification !== 'Frontend') continue;
    const targets = file.outgoing.filter((p) => ['Backend', 'Database'].includes(byPath.get(p)?.classification));
    if (targets.length) findings.push({ type: 'Potential coupling', files: [file.path, ...targets], evidence: 'Frontend imports backend or database classified files.', explanation: 'Path-based classifications suggest a cross-layer dependency. Confirm the intended boundary.' });
  }
  return findings;
}
