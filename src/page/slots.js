import { contains, coreOf, find, holds, unitOf } from '../core/page/tree.js';
import { byId, idOf, styleOf } from './frame.js';

const EDGE = 9; // this close to the edge of a box means beside it, not in it

const isRowBox = (el) => { const css = styleOf(el); return /flex/.test(css.display) ? !css.flexDirection.startsWith('column') : /grid/.test(css.display) ? css.gridTemplateColumns.split(' ').length > 1 : false; };

/**
 * Where a part lands when it is let go at a point: { parent, index, line } or null. `line` is where to draw the mark.
 * `moving` is the part being moved, which can't land in itself.
 */
export function slotAt(doc, tree, x, y, moving = null) {
  const movingNode = moving && find(tree, moving)?.node;
  let holder = doc.elementFromPoint(x, y);
  const canHold = (el) => { const found = find(tree, idOf(el)); return found && holds(found.node) && !(movingNode && contains(movingNode, found.node.id)); };
  while (holder && !canHold(holder)) holder = holder.parentElement;
  if (!holder) holder = byId(doc, tree.id);
  const outer = holder.getBoundingClientRect(), nearEdge = x < outer.left + EDGE || x > outer.right - EDGE || y < outer.top + EDGE || y > outer.bottom - EDGE;
  if (nearEdge && idOf(holder) !== tree.id) { let around = holder.parentElement; while (around && !canHold(around)) around = around.parentElement; if (around) holder = around; }

  const parent = find(tree, idOf(holder)).node, isRow = isRowBox(holder), nodes = parent.children.filter((child) => typeof child !== 'string'), boxes = nodes.map((child) => byId(doc, coreOf(child).id)?.getBoundingClientRect() || new DOMRect());
  // In a row that wraps, the line under the pointer decides first.
  const at = boxes.findIndex((box) => (isRow ? y < box.top || (y <= box.bottom && x < box.left + box.width / 2) : y < box.top + box.height / 2)), index = at < 0 ? nodes.length : at;
  const frame = holder.getBoundingClientRect(), next = boxes[index], last = boxes[index - 1];
  let line;
  if (!boxes.length) line = isRow ? { left: frame.left + 8, top: frame.top + 6, width: 0, height: Math.max(20, frame.height - 12) } : { left: frame.left + 8, top: frame.top + 8, width: Math.max(20, frame.width - 16), height: 0 };
  else if (isRow) { const beside = next && (!last || next.top < last.bottom) ? next : last, edge = beside === next ? (last && last.bottom > next.top ? (last.right + next.left) / 2 : next.left - 4) : last.right + 4; line = { left: edge, top: beside.top, width: 0, height: beside.height }; } else {
    const edge = next ? (last ? (last.bottom + next.top) / 2 : next.top - 5) : last.bottom + 5, wide = next || last;
    line = { left: wide.left, top: edge, width: wide.width, height: 0 };
  }
  return { parent: parent.id, index: index >= nodes.length ? parent.children.length : parent.children.indexOf(nodes[index]), line, around: { left: frame.left, top: frame.top, width: frame.width, height: frame.height } };
}

/** A size close to that of a neighbour becomes the same, so that nothing ends up almost equal. */
export function snapSize(doc, tree, id, side, size) {
  const found = find(tree, unitOf(tree, id)), key = side === 'width' ? 'width' : 'height';
  const others = (found?.parent?.children || []).filter((child) => typeof child !== 'string' && child.id !== found.node.id).map((child) => byId(doc, coreOf(child).id)?.getBoundingClientRect()[key]).filter(Boolean);
  const same = others.find((other) => Math.abs(other - size) <= 6);
  return same ? { size: Math.round(same * 10) / 10, isSame: true } : { size: Math.max(8, Math.round(size / 4) * 4), isSame: false };
}
