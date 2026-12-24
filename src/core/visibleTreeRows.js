// Flatten only expanded branches so the view can render a small window of rows.
export function getVisibleTreeRows(nodes, expandedPaths) {
  const rows = [];
  const stack = [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    stack.push({ node: nodes[i], depth: 0, parentPath: null });
  }
  while (stack.length) {
    const row = stack.pop();
    rows.push(row);
    if (row.node.type !== 'folder' || !expandedPaths.has(row.node.path)) continue;
    const children = row.node.children || [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i], depth: row.depth + 1, parentPath: row.node.path });
    }
  }
  return rows;
}
