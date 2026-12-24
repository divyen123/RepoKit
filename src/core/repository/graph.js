export const GRAPH_COLORS = {
  Frontend: '#6383df', Backend: '#ce8051', Database: '#9b75d4', Service: '#3f9e9b',
  Utility: '#7a91a4', Test: '#54a777', Configuration: '#b79648', Other: '#85858e', Package: '#bc6b9f',
};

function topFolder(path) {
  return path.includes('/') ? path.split('/')[0] : '(root)';
}

// Shared canvas layout for repository and impact graphs.
export function layoutGraphNodes(list) {
  const columns = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(list.length))));
  const nodes = list.map((node, index) => ({ ...node, x: (index % columns) * 220 + 20,
    y: Math.floor(index / columns) * 98 + 20 }));
  return { nodes, width: columns * 220, height: Math.max(1, Math.ceil(list.length / columns)) * 98 };
}

// The line between two boxes. Boxes in the same row or column with others between them are
// connected through the gap beside it, so the line never seems to touch the ones it passes.
export function edgePath(a, b) {
  const ax = a.x + 95, ay = a.y + 32, bx = b.x + 95, by = b.y + 32, dx = bx - ax, dy = by - ay;
  if (dy === 0 && Math.abs(dx) > 220) return `M ${ax} ${a.y} C ${ax} ${a.y - 36} ${bx} ${b.y - 36} ${bx} ${b.y}`;
  if (dx === 0 && Math.abs(dy) > 98) return `M ${a.x + 190} ${ay} C ${a.x + 226} ${ay} ${b.x + 226} ${by} ${b.x + 190} ${by}`;
  const ratio = Math.min(dx ? 95 / Math.abs(dx) : Infinity, dy ? 32 / Math.abs(dy) : Infinity);
  const x1 = ax + dx * ratio, y1 = ay + dy * ratio, x2 = bx - dx * ratio, y2 = by - dy * ratio;
  return `M ${x1} ${y1} Q ${(x1 + x2) / 2 + 15} ${(y1 + y2) / 2 - 20} ${x2} ${y2}`;
}

// Aggregate real edges when groups are collapsed. No inferred edges are added.
// Files in `pinned` always get a box of their own, in that order and before everything else,
// even when the analysis does not have them (deleted files and images, for example).
export function buildGraph(analysis, mode, expanded = [], limit = 80, focus = '', pinned = []) {
  const open = new Set(expanded), nodes = new Map(), fileKeys = new Map();
  const nameOf = (path) => path.split('/').at(-1);
  const pins = new Map(pinned.map((path, index) => [`file:${path}`, index])), names = new Map();
  for (const path of pinned) names.set(nameOf(path), (names.get(nameOf(path)) || 0) + 1);
  // Two pinned files called index.js are told apart by their folder.
  const labelFor = (path) => (names.get(nameOf(path)) > 1 && pins.has(`file:${path}`) ? path.split('/').slice(-2).join('/') : nameOf(path));
  function add(id, label, type, group = false) {
    if (!nodes.has(id)) nodes.set(id, { id, label, type, group, count: 0 });
    return nodes.get(id);
  }
  const groupFor = (file) => mode === 'architecture' ? file.classification : topFolder(file.path);
  const grouped = mode !== 'files' || analysis.files.length > limit;
  for (const file of analysis.files) {
    const group = groupFor(file), groupId = `group:${group}`;
    const isOpen = !grouped || open.has(groupId) || focus === file.path || pins.has(`file:${file.path}`);
    const id = isOpen ? `file:${file.path}` : groupId;
    const node = isOpen ? add(id, labelFor(file.path), file.classification) : add(id, group, mode === 'architecture' ? group : 'Other', true);
    node.count++;
    fileKeys.set(file.path, id);
  }
  for (const path of pinned) {
    if (fileKeys.has(path)) continue;
    add(`file:${path}`, labelFor(path), 'Other').count++;
    fileKeys.set(path, `file:${path}`);
  }
  const rawEdges = [];
  if (mode === 'packages') {
    for (const dependency of analysis.dependencies) add('package:' + dependency.name, dependency.name, 'Package');
    for (const item of analysis.external) {
      const id = `package:${item.package}`;
      const node = add(id, item.package, 'Package'); node.count++;
      rawEdges.push({ from: fileKeys.get(item.from), to: id });
    }
  } else for (const edge of analysis.edges) rawEdges.push({ from: fileKeys.get(edge.from), to: fileKeys.get(edge.to) });
  let list = [...nodes.values()];
  if (pinned.length) {
    const rank = (node) => pins.get(node.id) ?? pinned.length;
    list.sort((a, b) => rank(a) - rank(b));
  }
  // Keep the focused node visible when the rendering budget is exceeded.
  const focusId = fileKeys.get(focus);
  if (list.length > limit) {
    list.sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId));
    const kept = new Set(list.slice(0, limit - 1).map((n) => n.id));
    const rest = list.filter((n) => !kept.has(n.id));
    const overflow = { id: 'overflow', label: 'Other groups', type: 'Other', group: false, count: rest.reduce((n, v) => n + v.count, 0) };
    for (const edge of rawEdges) {
      if (!kept.has(edge.from)) edge.from = 'overflow';
      if (!kept.has(edge.to)) edge.to = 'overflow';
    }
    for (const [path, id] of fileKeys) if (!kept.has(id)) fileKeys.set(path, 'overflow');
    list = [...list.filter((n) => kept.has(n.id)), overflow];
  }
  const edges = new Map();
  for (const edge of rawEdges) {
    if (!edge.from || !edge.to || edge.from === edge.to) continue;
    const key = `${edge.from}\0${edge.to}`;
    if (edges.has(key)) edges.get(key).count++;
    else edges.set(key, { ...edge, count: 1 });
  }
  const allEdges = [...edges.values()];
  const visibleEdges = allEdges.length > 1200 ? allEdges.sort((a, b) => b.count - a.count).slice(0, 1200) : allEdges;
  return { ...layoutGraphNodes(list), edges: visibleEdges, hiddenEdges: allEdges.length - visibleEdges.length, focusId, fileKeys };
}

// Compute transitive downstream dependent counts mapped onto visible graph nodes.
export function computeBlastRadius(analysis, graph) {
  const counts = new Map();
  if (!analysis?.files?.length || !graph?.nodes?.length) return { counts, max: 0 };

  const reverse = new Map();
  for (const edge of analysis.edges || []) {
    if (!reverse.has(edge.to)) reverse.set(edge.to, []);
    reverse.get(edge.to).push(edge.from);
  }

  let max = 0;
  for (const file of analysis.files) {
    const seen = new Set([file.path]);
    const stack = [...(reverse.get(file.path) || [])];
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const next of reverse.get(cur) || []) {
        if (!seen.has(next)) stack.push(next);
      }
    }
    const radius = seen.size - 1;
    const nodeId = graph.fileKeys.get(file.path);
    if (!nodeId) continue;
    const prev = counts.get(nodeId) || 0;
    const nextVal = Math.max(prev, radius);
    counts.set(nodeId, nextVal);
    if (nextVal > max) max = nextVal;
  }

  return { counts, max };
}

// Project circular import chains onto visible graph node IDs.
export function findCycleSets(analysis, graph) {
  const rawCycles = analysis?.cycles || [];
  return rawCycles
    .map((chain, index) => {
      const files = Array.isArray(chain) ? chain : (chain?.files || []);
      const nodeIds = new Set(files.map((p) => graph.fileKeys.get(p)).filter(Boolean));
      return { index, files, nodeIds };
    })
    .filter((c) => c.files.length > 0 && c.nodeIds.size > 0);
}

// Generate safe Mermaid flowchart markup for the visible dependency graph.
// `marks` maps a node ID to the path, label and color it should carry in the diagram.
export function buildMermaidDiagram(graph, mode = 'folders', marks = null) {
  const lines = ['flowchart LR'];
  const styles = [];
  const idMap = new Map();
  const nodes = (graph?.nodes || []).slice(0, 80);

  nodes.forEach((node, idx) => {
    const safeId = `n${idx}`;
    idMap.set(node.id, safeId);
    const mark = marks?.get(node.id);
    const labelText = mark ? `${mark.path} · ${mark.label}` : node.group ? `${node.label} (${node.count} files)` : node.label;
    const escaped = String(labelText).replace(/"/g, "'").replace(/[<>]/g, '').replace(/[\r\n]+/g, ' ');
    lines.push(`  ${safeId}["${escaped}"]`);
    if (mark) styles.push(`  style ${safeId} stroke:${mark.hex},${mark.changed ? 'stroke-width:3px' : 'stroke-dasharray:4 3'}`);
  });

  const edges = (graph?.edges || []).slice(0, 160);
  for (const edge of edges) {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (!from || !to || from === to) continue;
    lines.push(edge.count > 1 ? `  ${from} -->|${edge.count}| ${to}` : `  ${from} --> ${to}`);
  }

  if (nodes.length === 0) lines.push(`  empty["No ${mode} nodes detected"]`);
  return [...lines, ...styles].join('\n');
}
