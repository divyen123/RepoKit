import { contains, coreOf, find, holds, mainOf, partName, unitOf } from '../core/page/tree.js';
import { byId, styleOf } from './frame.js';

// Finds the place where a part lands when it is let go. All sizes are those of the page. `reach` says how much of it one pixel of
// the screen is, so that every zone is as easy to hit on a page that is shown small.

const EDGE = 10, SIDE = 64, END = 30; // pixels of the screen: out of a box, beside a part, above or below a part in a row

const isRowBox = (el) => { const css = styleOf(el); return /flex/.test(css.display) ? !css.flexDirection.startsWith('column') : /grid/.test(css.display) ? css.gridTemplateColumns.split(' ').length > 1 : false; };
const isIn = (box, x, y) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
const placeOf = ({ left, top, width, height }) => ({ left, top, width, height });
/** The room that a box has for its parts. */
const roomIn = (el) => { const css = styleOf(el); return el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight); };

const kidsOf = (doc, parent) => parent.children.flatMap((node, index) => { const core = typeof node === 'string' ? null : coreOf(node), box = core && byId(doc, core.id)?.getBoundingClientRect(); return box && (box.width || box.height) ? [{ node, core, index, box }] : []; });

/** Between two parts of a box: the line to draw there, and what to call the place. */
function between(doc, parent, el, kids, at, isRow) {
  const next = kids[at], last = kids[at - 1], frame = el.getBoundingClientRect(), around = placeOf(frame), index = next ? next.index : last ? last.index + 1 : 0;
  if (!kids.length) { const css = styleOf(el), left = frame.left + parseFloat(css.paddingLeft), top = frame.top + parseFloat(css.paddingTop); return { parent: parent.id, index, around, room: roomIn(el), words: `Into the ${partName(parent).toLowerCase()}`, line: isRow ? { left, top, width: 0, height: Math.max(24, frame.bottom - top - 8) } : { left, top, width: roomIn(el), height: 0 } }; }
  // In a row that wraps, the line belongs to the part that is on the same line of the row.
  const isNext = next && (!last || !isRow || next.box.top < last.box.bottom), beside = isNext ? next : last, words = `${isRow ? (isNext ? 'Left of' : 'Right of') : isNext ? 'Above' : 'Below'} ${partName(beside.node)}`;
  if (isRow) return { parent: parent.id, index, around, room: roomIn(el), words, line: { left: isNext ? (last && last.box.bottom > next.box.top ? (last.box.right + next.box.left) / 2 : next.box.left - 5) : last.box.right + 5, top: beside.box.top, width: 0, height: beside.box.height } };
  return { parent: parent.id, index, around, room: roomIn(el), words, line: { left: beside.box.left, top: isNext ? (last ? (last.box.bottom + next.box.top) / 2 : next.box.top - 5) : last.box.bottom + 5, width: beside.box.width, height: 0 } };
}

/**
 * { parent, index, wrap, isNewSection, line, around, words, room, key } or null. `line` is where to draw the mark, `around` the box it lies in.
 * `moving` is the part that is being moved, which can't land in itself. `kind` is 'page' for the page's header and footer, 'section' for whole
 * sections and '' for everything else. `hasForm` keeps a form out of other forms.
 */
export function slotAt(doc, tree, { x, y, reach = 1, moving = null, kind = '', hasForm = false }) {
  const movingNode = moving && find(tree, moving)?.node, main = mainOf(tree), mainEl = byId(doc, main.id), rootEl = byId(doc, tree.id);
  if (!mainEl || !rootEl) return null;
  const done = (slot, extra) => { const all = { ...slot, ...extra }; return { ...all, key: `${all.parent} ${all.index} ${all.wrap ? `${all.wrap.id} ${all.wrap.isBefore}` : ''} ${Math.round(all.line.left)} ${Math.round(all.line.top)}` }; };
  const stacked = (parent, el) => { const kids = kidsOf(doc, parent), at = kids.findIndex(({ box }) => y < box.top + box.height / 2); return done(between(doc, parent, el, kids, at < 0 ? kids.length : at, false)); };
  if (kind === 'page') return stacked(tree, rootEl);
  if (kind === 'section') return stacked(main, mainEl);

  const canHold = (core, isInForm) => holds(core) && !(movingNode && contains(movingNode, core.id)) && !(hasForm && (isInForm || core.tag === 'form'));
  // The header and the footer can take small parts as well. Everything else belongs into the sections between them.
  const outer = kidsOf(doc, tree).find(({ core, box }) => core.id !== main.id && isIn(box, x, y)), sections = kidsOf(doc, main);
  let holder;
  if (outer && canHold(outer.core)) holder = outer.core;
  else {
    const near = sections.toSorted((a, b) => Math.max(a.box.top - y, y - a.box.bottom, 0) - Math.max(b.box.top - y, y - b.box.bottom, 0))[0], isEdge = near && !near.core.box && (y < near.box.top + EDGE * reach || y > near.box.bottom - EDGE * reach);
    if (!near || isEdge || !canHold(near.core)) return done(stacked(main, mainEl), { isNewSection: true });
    holder = near.core;
  }
  for (let isInForm = holder.tag === 'form'; ;) {
    const el = byId(doc, holder.id), isRow = isRowBox(el), kids = kidsOf(doc, holder), over = kids.find(({ box }) => isIn(box, x, y));
    /** Next to a part that is alone on its line, or above or below one in a row. */
    const joined = ({ node, index, box }, isBeside, isBefore) => done({ parent: holder.id, index, wrap: { id: node.id, kind: isBeside ? 'row' : 'column', isBefore }, around: placeOf(box), room: isBeside ? Math.max((roomIn(el) - 16) / 2, roomIn(el) - box.width - 16) : box.width, words: `${isBeside ? (isBefore ? 'Left of' : 'Right of') : isBefore ? 'Above' : 'Below'} ${partName(node)}`,
      line: isBeside ? { left: isBefore ? box.left - 5 : box.right + 5, top: box.top, width: 0, height: box.height } : { left: box.left, top: isBefore ? box.top - 5 : box.bottom + 5, width: box.width, height: 0 } });
    // The empty room beside a small part, such as a button in a column, is a place next to it.
    const level = !over && !isRow && kids.find(({ node, core, box }) => node.id !== moving && core.tag !== 'hr' && y > box.top && y < box.bottom);
    if (level) return joined(level, true, x < level.box.left);
    if (!over) { const at = kids.findIndex(({ box }) => (isRow ? y < box.top || (y <= box.bottom && x < box.left + box.width / 2) : y < box.top + box.height / 2)); return done(between(doc, holder, el, kids, at < 0 ? kids.length : at, isRow)); }
    const { box, core } = over;
    if (over.node.id === moving) return null;
    // The edge of a box leads to what is around it. But the end of a row in a column is still a place in the row, and so for a column in a row.
    const edge = (size) => Math.min(EDGE * reach, size * 0.2), isInnerRow = holds(core) && isRowBox(byId(doc, core.id));
    const isAtEdge = ((isRow || !isInnerRow) && (x < box.left + edge(box.width) || x > box.right - edge(box.width))) || ((!isRow || isInnerRow) && (y < box.top + edge(box.height) || y > box.bottom - edge(box.height)));
    if (canHold(core, isInForm) && !isAtEdge) { holder = core; isInForm ||= core.tag === 'form'; continue; }
    // Near its sides a part gets company: a row in a column, and a column in a row.
    const u = (x - box.left) / box.width, v = (y - box.top) / box.height, side = Math.min(0.25, (SIDE * reach) / box.width), end = Math.min(0.25, (END * reach) / box.height);
    const isBeside = !isRow && core.tag !== 'hr' && box.width > 40 * reach && (u < side || u > 1 - side), isStacked = isRow && box.height > 60 * reach && (v < end || v > 1 - end), isBefore = isBeside ? u < 0.5 : isStacked ? v < 0.5 : isRow ? u < 0.5 : v < 0.5;
    if (isBeside || isStacked) return joined(over, isBeside, isBefore);
    return done(between(doc, holder, el, kids, kids.indexOf(over) + (isBefore ? 0 : 1), isRow));
  }
}

/** Which place a row of the outline stands for: above it, below it, or in it. The middle of a box is the way into it. */
export function slotAtRow(tree, row, y, { kind, move }) {
  const main = mainOf(tree), box = row.getBoundingClientRect(), share = (y - box.top) / box.height, id = row.dataset.outline;
  let at = find(tree, id);
  if (!at || (move && contains(find(tree, move).node, id))) return null;
  const done = (parent, index, where) => ({ parent: parent.id, index, key: `${id} ${where}`, row: { id, where }, words: where === 'into' ? `Into ${partName(at.node)}` : `${where === 'above' ? 'Above' : 'Below'} ${partName(at.node)}` });
  // Whole sections, the header and the footer have their own level, so the row of a small part stands for the section it is in.
  if (kind) { const home = kind === 'page' ? tree : main; while (at.parent && at.parent !== home) at = find(tree, at.parent.id); if (!at.parent) return null; return done(home, at.index + (share < 0.5 ? 0 : 1), share < 0.5 ? 'above' : 'below'); }
  const core = coreOf(at.node), isTop = at.parent === main || at.parent === tree;
  if (isTop || (core.box && share > 0.28 && share < 0.72)) return holds(core) ? done(core, isTop && share < 0.4 ? 0 : core.children.length, 'into') : null;
  return done(at.parent, at.index + (share < 0.5 ? 0 : 1), share < 0.5 ? 'above' : 'below');
}

/** A size close to that of a neighbour becomes the same, so that nothing ends up almost equal. */
export function snapSize(doc, tree, id, side, size) {
  const found = find(tree, unitOf(tree, id)), key = side === 'width' ? 'width' : 'height';
  const others = (found?.parent?.children || []).filter((child) => typeof child !== 'string' && child.id !== found.node.id).map((child) => byId(doc, coreOf(child).id)?.getBoundingClientRect()[key]).filter(Boolean);
  const same = others.find((other) => Math.abs(other - size) <= 6);
  return same ? { size: Math.round(same * 10) / 10, isSame: true } : { size: Math.max(8, Math.round(size / 4) * 4), isSame: false };
}
