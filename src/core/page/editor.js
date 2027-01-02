// Geometry is in the preview's CSS pixels, independent of its display scale.
export const sides = ['top', 'right', 'bottom', 'left'];
export const px = (n) => Math.round(n * 10) / 10 + 'px';

export function undoGroup(changes) {
  const batch = changes.at(-1)?.batch;
  let from = Math.max(0, changes.length - 1);
  if (batch) while (from && changes[from - 1].batch === batch) from--;
  return [changes.slice(0, from), changes.slice(from)];
}

export function shiftPosition(base, dx, dy) {
  const [x, y, z] = base && base !== 'none' ? base.match(/calc\([^)]*\)|\S+/g) : [];
  const plus = (v, n) => !v || /^[-.\d]+px$/.test(v) ? px((parseFloat(v) || 0) + n)
    : !n ? v : `calc(${v} ${n < 0 ? '-' : '+'} ${px(Math.abs(n))})`;
  return [plus(x, dx), plus(y, dy), z].filter(Boolean).join(' ');
}

export function dragStyle(item, mode, edge, dx, dy) {
  if (mode === 'move') return { translate: shiftPosition(item.translate, dx, dy) };
  if (mode === 'resize') {
    const changes = {};
    const left = edge.includes('w'), top = edge.includes('n');
    const w = Math.max(1, item.width + (left ? -dx : dx)), h = Math.max(1, item.height + (top ? -dy : dy));
    if (/[ew]/.test(edge)) changes.width = px(w);
    if (/[ns]/.test(edge)) changes.height = px(h);
    if (left || top) changes.translate = shiftPosition(item.translate, left ? item.width - w : 0, top ? item.height - h : 0);
    return changes;
  }
  const [part, side] = edge.split('-');
  const delta = { top: dy, right: -dx, bottom: -dy, left: dx }[side];
  const margin = part === 'margin', value = item[edge] + (margin ? -delta : delta);
  return { [edge]: px(margin ? value : Math.max(0, value)) };
}

export function snapMove(box, others, dx, dy, tolerance) {
  function nearest(axis, size, amount) {
    let best = tolerance, line, offset = 0;
    for (const other of others) {
      for (const fraction of [0, 0.5, 1]) {
        const at = other[axis] + other[size] * fraction;
        const diff = at - (box[axis] + box[size] * fraction + amount);
        if (Math.abs(diff) <= best) { line = at; best = Math.abs(diff); offset = diff; }
      }
    }
    return [Math.round(amount + offset), line];
  }
  const [x, vertical] = nearest('x', 'w', dx), [y, horizontal] = nearest('y', 'h', dy);
  return { x, y, vertical, horizontal };
}

export function distances(a, b) {
  return { x: Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), y: Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h) };
}

export function cssPreview(changes) {
  const lines = [];
  for (const change of changes) {
    const selector = change.css || change.selector || '/* select ' + change.target + ' */';
    if (change.kind === 'text') lines.push('/* Update text in ' + selector.replaceAll('*/', '* /') + ' */');
    else if (change.kind === 'duplicate') lines.push(`/* Duplicate ${selector.replaceAll('*/', '* /')} and mark the new element */\n[data-copy="${change.copy}"] { ${change.value} }`);
    else if (change.prop && !change.isRename) lines.push(`${selector} { ${change.prop}: ${change.value}${change.important ? ' !important' : ''}; }`);
  }
  return lines.join('\n');
}
