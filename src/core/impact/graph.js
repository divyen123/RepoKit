import { layoutGraphNodes } from '../repository/graph.js';

const PRIORITY = ['Critical', 'High', 'Medium', 'Low'];

export function buildImpactGraph(findings, expanded = [], selected = '', limit = 120) {
  const grouped = findings.length > 60;
  const open = new Set(expanded), nodes = new Map(), keys = new Map();
  for (const f of findings) {
    const folder = f.path.includes('/') ? f.path.split('/')[0] : '(root)';
    const group = grouped && !f.virtual && !open.has(folder);
    const id = group ? 'group:' + folder : 'file:' + f.path;
    const node = nodes.get(id) || { id, label: group ? folder : f.path, group, count: 0,
      priority: f.priority, target: false, screen: false };
    node.count++; node.target ||= f.relationship === 'target'; node.screen ||= Boolean(f.screen);
    if (PRIORITY.indexOf(f.priority) < PRIORITY.indexOf(node.priority)) node.priority = f.priority;
    nodes.set(id, node); keys.set(f.path, id);
  }
  const list = [...nodes.values()];
  const selectedId = keys.get(selected);
  if (list.length > limit) {
    list.sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId) ||
      Number(b.target) - Number(a.target));
  }
  const visible = list.slice(0, limit), ids = new Set(visible.map((n) => n.id));
  const edges = new Map();
  for (const f of findings) {
    if (f.impactPath.length < 2) continue;
    const from = keys.get(f.impactPath.at(-2)), to = keys.get(f.path);
    if (!from || !to || from === to || !ids.has(from) || !ids.has(to)) continue;
    edges.set(from + '\0' + to, { from, to, inferred: f.evidence.startsWith('Related test for ') });
  }
  return { ...layoutGraphNodes(visible), edges: [...edges.values()].slice(0, 1200), hidden: list.length - visible.length, selectedId, keys };
}
