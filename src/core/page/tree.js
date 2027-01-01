import { KINDS } from './names.js';

// The page that is being built, as a tree of elements: { id, tag, attrs, style, children, box, name, group }.
// `box` marks the rows, columns and grids that hold other parts, `name` is what people see for one, and `group` is the kind of part it was
// on the page it came from. `isAuto` marks what RepoKit put in by itself. Nothing here changes a tree, every edit returns a new one.

const isNode = (item) => typeof item !== 'string';
let nextId = 1;
const newId = () => `b${nextId++}`;

export const element = (tag, attrs = {}, children = [], more = {}) => ({ id: newId(), tag, attrs, style: {}, children, ...more });
const LAYOUT = {
  row: { display: 'flex', 'flex-direction': 'row', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '16px' },
  column: { display: 'flex', 'flex-direction': 'column', gap: '16px' },
  grid: { display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '16px' },
};
const BOXES = { row: 'Row', column: 'Column', grid: 'Grid' };
export function box(kind, children = [], { style, ...more } = {}) { const node = element('div', {}, [], { box: kind, name: BOXES[kind], style: { ...LAYOUT[kind], ...style }, ...more }); return { ...node, children: children.map((child) => (isNode(child) ? fit(child, node) : child)) }; }
export const section = (children = [], { style, ...more } = {}) => box('column', children, { tag: 'section', name: 'Section', style: { gap: '24px', padding: '32px', ...style }, ...more });

/** A page is a stack of sections between a header and a footer. `ground` is the background it stands on. */
export const emptyPage = (ground = {}) => element('div', {}, [element('main', {}, [section([], { isAuto: true })], { box: 'column', name: 'Page' })], { box: 'column', name: 'Page', style: ground });
export const mainOf = (tree) => tree.children.find((child) => child.tag === 'main');
/** True as long as nothing was put on the page. */
export const isBlank = (tree) => tree.children.length === 1 && mainOf(tree).children.every((child) => child.isAuto && !child.children.length);

export const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'source', 'track', 'wbr']);

/** The same subtree with new ids, for a copy or for a part taken from the shelf. */
export function fresh(node, ids) {
  const id = newId(), copy = { ...node, id };
  if (node.workbenchId) {
    copy.workbenchId = 'workbench-' + id;
    ids = { before: node.workbenchId, after: copy.workbenchId };
  }
  if (ids) {
    copy.attrs = { ...node.attrs };
    for (const key of ['id', 'aria-controls', 'aria-labelledby', 'aria-describedby']) {
      if (copy.attrs[key]?.startsWith(ids.before + '-')) copy.attrs[key] = ids.after + copy.attrs[key].slice(ids.before.length);
    }
  }
  copy.children = node.children.map((child) => isNode(child) ? fresh(child, ids) : child);
  return copy;
}

// Only attached parts contribute styles and local downloads, so undo and removal also remove them.
export function pageExtras(tree) {
  const sheets = new Set(), files = new Map();
  function visit(node) {
    if (node.sheet) sheets.add(node.sheet);
    if (node.attachment) files.set(node.attachment.name, node.attachment.blob);
    for (const child of node.children) if (isNode(child)) visit(child);
  }
  visit(tree);
  return { css: [...sheets].join('\n'), files };
}

export function find(tree, id, parent = null) {
  if (tree.id === id) return { node: tree, parent, index: parent ? parent.children.indexOf(tree) : 0 };
  for (const child of tree.children) { const found = isNode(child) && find(child, id, tree); if (found) return found; }
  return null;
}
export const pathTo = (tree, id) => { if (tree.id === id) return [tree]; for (const child of tree.children) { const rest = isNode(child) && pathTo(child, id); if (rest) return [tree, ...rest]; } return null; };
export const contains = (tree, id) => Boolean(find(tree, id));
/** The first element for which `test` says yes, from the outside in. */
export const findIn = (node, test) => { if (test(node)) return node; for (const child of node.children) { const found = isNode(child) && findIn(child, test); if (found) return found; } return null; };

/** Some parts come with a wrapper that only passes a look on. It is not a box of its own, and it goes where its part goes. */
export const isShell = (node) => node.style.display === 'contents';
export function unitOf(tree, id) { const path = pathTo(tree, id) || []; let at = path.length - 1; while (at > 0 && isShell(path[at - 1]) && path[at - 1].children.length === 1) at -= 1; return path[at]?.id ?? id; }
export const coreOf = (node) => (isShell(node) && node.children.length === 1 && isNode(node.children[0]) ? coreOf(node.children[0]) : node);
const withCore = (node, core) => (coreOf(node) === node ? core : { ...node, children: [withCore(node.children[0], core)] });

/** All words of a part. */
export const textIn = (node) => node.children.map((child) => (isNode(child) ? (child.tag === 'svg' ? '' : textIn(child)) : child)).join(' ').replace(/\s+/g, ' ').trim();
const short = (text) => (text.length > 32 ? `${text.slice(0, 31).trimEnd()}…` : text);
export const isControl = (node) => /^(?:input|select|textarea)$/.test(node.tag);
/** What people would call a part. A box with a heading in it is called by that. */
export function partName(node) {
  const core = coreOf(node), heading = findIn(core, ({ tag }) => /^(?:h[1-6]|legend|caption|summary)$/.test(tag)), isField = core.tag === 'label' && Boolean(findIn(core, isControl));
  const kind = core.name || (isField && 'Field') || KINDS[core.tag] || (core.children.some((child) => !isNode(child) && child.trim()) ? 'Text' : 'Box');
  if (core.box && !heading) return kind;
  const words = short(core.attrs['aria-label'] || (isField ? core.children.filter((child) => !isNode(child)).join(' ').trim() : textIn(heading || core)) || core.attrs.placeholder || core.attrs.alt || '');
  return words && words !== kind ? `${kind} “${words}”` : kind;
}

const isButton = (node) => node.tag === 'button' || (node.tag === 'a' && Boolean(node.attrs.class));
/** Things that fill a line of their own. In a row they share the room, and on a narrow screen they go below each other. */
const isBig = (node) => Boolean(node.box) || /^(?:form|table|article|section|aside|ul|ol|dl|p|blockquote|fieldset|details)$/.test(node.tag) || node.group === 'Cards' || node.style.width === '100%';
const SHARE = '1 1 240px';
/** Fits a part to the box it lies in. In a column a button would become as wide as the column. */
function fit(node, parent) {
  if (!parent.box) return node;
  const core = coreOf(node), style = { ...core.style }, isColumn = parent.style.display === 'flex' && parent.box === 'column';
  if (isButton(core)) { if (isColumn && !parent.style['align-items']) style['align-self'] ??= 'flex-start'; else if (style['align-self'] === 'flex-start') delete style['align-self']; }
  if (isBig(core)) { if (parent.box === 'row' && !style.flex && (!style.width || style.width === '100%')) style.flex = SHARE; else if (parent.box !== 'row' && style.flex === SHARE) delete style.flex; }
  // Where parts keep to the middle, a box would be as narrow as what is in it, and an empty one would have no room at all.
  const side = isColumn && parent.style['align-items'];
  if (core.box && side && side !== 'stretch' && !style.width) { style['align-self'] ??= 'stretch'; if (core.box === 'row') style['justify-content'] ??= side; } else if (core.box && style['align-self'] === 'stretch') delete style['align-self'];
  const names = Object.keys(style);
  return names.length === Object.keys(core.style).length && names.every((name) => style[name] === core.style[name]) ? node : withCore(node, { ...core, style });
}

/** Can other parts be put into it? Rows and columns can, and everything that already holds parts next to each other. */
export const holds = (node) => Boolean(node.box) || (!isShell(node) && !VOID.has(node.tag) && !/^(?:button|a|label|select|svg|p|h[1-6]|table|thead|tbody|tr|ul|ol|details)$/.test(node.tag) && node.children.length > 0 && node.children.every(isNode));

export function edit(tree, id, change) {
  if (tree.id === id) return change(tree);
  let isTouched = false;
  const children = tree.children.map((child) => { const next = isNode(child) ? edit(child, id, change) : child; isTouched ||= next !== child; return next; });
  return isTouched ? { ...tree, children } : tree;
}
const putIn = (tree, parentId, index, node) => edit(tree, parentId, (parent) => ({ ...parent, children: parent.children.toSpliced(index, 0, fit(node, parent)) }));
const cutOut = (tree, id) => { const found = find(tree, id); return found?.parent ? edit(tree, found.parent.id, (parent) => ({ ...parent, children: parent.children.filter((child) => child.id !== id) })) : tree; };

/** Takes away what RepoKit made by itself once nobody needs it: a row for two parts with one left, and a section with none. */
function tidy(node, isRoot = true) {
  let children = node.children.flatMap((child) => { if (!isNode(child)) return [child]; const next = tidy(child, false); return next.isAuto && next.tag === 'div' && next.children.length < 2 ? next.children.map((only) => (isNode(only) ? fit(only, node) : only)) : [next]; });
  // A header that lies over the page would cover the top of it.
  if (isRoot) { const at = children.findIndex((child) => child.tag === 'main'), clear = Math.max(0, ...children.slice(0, Math.max(at, 0)).map((child) => coreOf(child).clear || 0)), main = children[at]; if (main && (main.style['padding-top'] || '') !== (clear ? `${clear}px` : '')) children = children.with(at, { ...main, style: clear ? { 'padding-top': `${clear}px` } : {} }); }
  if (node.tag === 'main') { const used = children.filter((child) => !child.isAuto || child.children.length); children = used.length ? used : [children.find((child) => child.isAuto) || section([], { isAuto: true })]; }
  return children.length === node.children.length && children.every((child, i) => child === node.children[i]) ? node : { ...node, children };
}

/**
 * Puts a part where a slot says: { parent, index }, or beside another part in a new row or column, { wrap: { id, kind, isBefore } }.
 * `isNewSection` gives it a section of its own.
 */
export function place(tree, { parent, index, wrap, isNewSection }, node) {
  if (!wrap) return tidy(putIn(tree, parent, index, isNewSection ? section([node], { isAuto: true }) : node));
  const at = find(tree, wrap.id);
  if (!at?.parent) return tree;
  const around = box(wrap.kind, [], { isAuto: true });
  return tidy(putIn(cutOut(tree, wrap.id), at.parent.id, at.index, { ...around, children: (wrap.isBefore ? [node, at.node] : [at.node, node]).map((part) => fit(part, around)) }));
}
/** Moves a part to a slot, which counts the places as they are before the move. */
export function moveTo(tree, id, slot) {
  const found = find(tree, id);
  if (!found?.parent || contains(found.node, slot.wrap?.id ?? slot.parent)) return tree;
  if (slot.wrap || slot.isNewSection || found.parent.id !== slot.parent) return place(cutOut(tree, id), slot.isNewSection && found.parent.id === slot.parent && found.index < slot.index ? { ...slot, index: slot.index - 1 } : slot, found.node);
  const index = found.index < slot.index ? slot.index - 1 : slot.index;
  return index === found.index ? tree : putIn(cutOut(tree, id), slot.parent, index, found.node);
}
export const takeOut = (tree, id) => { const next = cutOut(tree, id); return next === tree ? tree : tidy(next); };
/** One place further in its box. At the end of a box it goes on in what is around, and at the end of a section in the next one. */
export function step(tree, id, by) {
  const at = find(tree, unitOf(tree, id)), out = at?.parent && find(tree, at.parent.id), index = at ? at.index + by : 0;
  if (!out) return tree;
  if (index >= 0 && index < at.parent.children.length) return at.node.tag === 'main' || at.parent.children[index].tag === 'main' ? tree : moveTo(tree, at.node.id, { parent: at.parent.id, index: by > 0 ? index + 1 : index });
  if (!out.parent || at.parent.tag === 'main') return tree;
  if (out.parent.tag !== 'main') return holds(out.parent) ? moveTo(tree, at.node.id, { parent: out.parent.id, index: by > 0 ? out.index + 1 : out.index }) : tree;
  const next = out.parent.children[out.index + by];
  return next && holds(next) ? moveTo(tree, at.node.id, { parent: next.id, index: by > 0 ? 0 : next.children.length }) : tree;
}
export function duplicate(tree, id) {
  const found = find(tree, id);
  if (!found?.parent) return { tree, id };
  const copy = fresh(found.node);
  return { tree: putIn(tree, found.parent.id, found.index + 1, copy), id: copy.id };
}
/** Puts an empty box around a part. */
export function wrapIn(tree, id, around) { const at = find(tree, id); return at?.parent ? putIn(cutOut(tree, id), at.parent.id, at.index, { ...around, children: [fit(at.node, around)] }) : tree; }
/** Takes a box away and leaves what was in it. */
export function unwrap(tree, id) { const at = find(tree, id); return at?.parent ? tidy(edit(tree, at.parent.id, (parent) => ({ ...parent, children: parent.children.toSpliced(at.index, 1, ...at.node.children.map((child) => fit(child, parent))) }))) : tree; }

export const setStyle = (tree, id, styles) => edit(tree, id, (node) => ({ ...node, style: Object.fromEntries(Object.entries({ ...node.style, ...styles }).filter(([, value]) => value !== null && value !== '')) }));
export const setAttrs = (tree, id, attrs) => edit(tree, id, (node) => ({ ...node, attrs: Object.fromEntries(Object.entries({ ...node.attrs, ...attrs }).filter(([, value]) => value !== null)) }));
export const setTag = (tree, id, tag) => edit(tree, id, (node) => ({ ...node, tag }));
/** Makes a row of a column, and so on. What was set by hand, such as the gap, stays. */
export const setBox = (tree, id, kind) => edit(tree, id, (node) => {
  const own = Object.fromEntries(Object.entries(node.style).filter(([name]) => name === 'gap' || !(name in LAYOUT.row || name in LAYOUT.grid || name === 'justify-content')));
  const next = { ...node, box: kind, name: Object.values(BOXES).includes(node.name) ? BOXES[kind] : node.name, isAuto: false, style: { ...LAYOUT[kind], ...own } };
  return { ...next, children: node.children.map((child) => (isNode(child) ? fit(child, next) : child)) };
});

/** The words of a part: its only text, wherever it stands between icons. Null when it has none or several. */
export function wordsOf(node) { const texts = node.children.filter((child) => !isNode(child) && child.trim()); return texts.length === 1 ? texts[0].trim() : null; }
export const setWords = (tree, id, words) => edit(tree, id, (node) => { const at = node.children.findIndex((child) => !isNode(child) && child.trim()); return at < 0 ? node : { ...node, children: node.children.with(at, words) }; });
/** The lines of a list or the choices of a menu, and new ones in the look of the first. */
export const linesOf = (node) => (/^(?:ul|ol|select)$/.test(node.tag) && node.children.length && node.children.every((child) => isNode(child) && !child.children.some(isNode)) ? node.children.map(textIn) : null);
export const setLines = (tree, id, lines) => edit(tree, id, (node) => ({ ...node, children: lines.map((line, i) => ({ ...(node.children[i] || fresh(node.children[0])), children: [line], ...(node.tag === 'select' ? { attrs: { value: line } } : {}) })) }));

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const quote = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
export const styleText = (style, isLoud) => Object.entries(style).map(([prop, value]) => `${prop}: ${value}${isLoud?.(prop) ? ' !important' : ''}`).join('; ');
// What was set by hand shows even where the project marks its own styles with !important. Only movement stays off.
const isShown = (prop) => !/^(?:transition|animation)/.test(prop);
/** Everything an element is drawn with while building. Each one carries its id. */
export const drawnAttrs = (node) => ({ 'data-rk': node.id, ...(node.box ? { 'data-rk-box': node.box } : {}), ...(node.name ? { 'data-rk-name': node.name } : {}), ...node.attrs, ...(Object.keys(node.style).length ? { style: styleText(node.style, isShown) } : {}) });
export function toHtml(node) {
  if (!isNode(node)) return escape(node);
  const open = `<${node.tag}${Object.entries(drawnAttrs(node)).map(([name, value]) => ` ${name}="${quote(value)}"`).join('')}>`;
  return VOID.has(node.tag) ? open : `${open}${node.children.map(toHtml).join('')}</${node.tag}>`;
}
