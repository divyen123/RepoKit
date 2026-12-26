// The page that is being built, as a tree of elements: { id, tag, attrs, style, children, box, group }.
// `box` marks the rows and columns that hold other parts. Nothing here changes a tree, every edit returns a new one.

let nextId = 1;
const newId = () => `b${nextId++}`;

export const element = (tag, attrs = {}, children = [], more = {}) => ({ id: newId(), tag, attrs, style: {}, children, ...more });
export const box = (kind, children = []) => element('div', {}, children, { box: kind, style: { display: 'flex', 'flex-direction': kind, ...(kind === 'row' ? { 'flex-wrap': 'wrap', 'align-items': 'center' } : {}), gap: '16px' } });
export const emptyPage = () => element('main', {}, [], { box: 'column', style: { display: 'flex', 'flex-direction': 'column', gap: '24px', padding: '32px' } });

const isNode = (item) => typeof item !== 'string';
export const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'source', 'track', 'wbr']);

/** The same subtree with new ids, for a copy or for a part taken from the shelf. */
export const fresh = (node) => ({ ...node, id: newId(), children: node.children.map((child) => (isNode(child) ? fresh(child) : child)) });

export function find(tree, id, parent = null) {
  if (tree.id === id) return { node: tree, parent, index: parent ? parent.children.indexOf(tree) : 0 };
  for (const child of tree.children) { const found = isNode(child) && find(child, id, tree); if (found) return found; }
  return null;
}
export const pathTo = (tree, id) => { if (tree.id === id) return [tree]; for (const child of tree.children) { const rest = isNode(child) && pathTo(child, id); if (rest) return [tree, ...rest]; } return null; };
export const contains = (tree, id) => Boolean(find(tree, id));
export const countParts = (tree) => tree.children.reduce((sum, child) => sum + (isNode(child) ? 1 + countParts(child) : 0), 0);

/** Some parts come with a wrapper that only passes a look on. It is not a box of its own, and it goes where its part goes. */
export const isShell = (node) => node.style.display === 'contents';
export function unitOf(tree, id) { const path = pathTo(tree, id) || []; let at = path.length - 1; while (at > 0 && isShell(path[at - 1]) && path[at - 1].children.length === 1) at -= 1; return path[at]?.id ?? id; }
export const coreOf = (node) => (isShell(node) && node.children.length === 1 && isNode(node.children[0]) ? coreOf(node.children[0]) : node);

const isButton = (node) => node.tag === 'button' || (node.tag === 'a' && Boolean(node.attrs.class));
/** A button in a column would become as wide as the column. In a row that rule is not needed. */
export function settle(tree, id) {
  const found = find(tree, id), core = found && coreOf(found.node), side = found?.parent?.style;
  if (!found?.parent?.box || !isButton(core)) return tree;
  const isColumn = side['flex-direction'] === 'column' && !side['align-items'], now = core.style['align-self'];
  return isColumn && !now ? setStyle(tree, core.id, { 'align-self': 'flex-start' }) : !isColumn && now === 'flex-start' ? setStyle(tree, core.id, { 'align-self': null }) : tree;
}

/** Can other parts be put into it? Rows and columns can, and everything that already holds parts next to each other. */
export const holds = (node) => Boolean(node.box) || (!isShell(node) && !VOID.has(node.tag) && !/^(?:button|a|label|select|svg|p|h[1-6]|table|thead|tbody|tr|ul|ol)$/.test(node.tag) && node.children.length > 0 && node.children.every(isNode));

export function edit(tree, id, change) {
  if (tree.id === id) return change(tree);
  let isTouched = false;
  const children = tree.children.map((child) => { const next = isNode(child) ? edit(child, id, change) : child; isTouched ||= next !== child; return next; });
  return isTouched ? { ...tree, children } : tree;
}
export const insert = (tree, parentId, index, node) => edit(tree, parentId, (parent) => ({ ...parent, children: parent.children.toSpliced(index, 0, node) }));
export const remove = (tree, id) => { const found = find(tree, id); return found?.parent ? edit(tree, found.parent.id, (parent) => ({ ...parent, children: parent.children.filter((child) => child.id !== id) })) : tree; };

/** Moves a part. `index` counts the places as they are before the move. */
export function move(tree, id, parentId, index) {
  const found = find(tree, id);
  if (!found?.parent || contains(found.node, parentId)) return tree;
  const at = found.parent.id === parentId && found.index < index ? index - 1 : index;
  if (found.parent.id === parentId && at === found.index) return tree;
  return insert(remove(tree, id), parentId, at, found.node);
}
export function duplicate(tree, id) {
  const found = find(tree, id);
  if (!found?.parent) return { tree, id };
  const copy = fresh(found.node);
  return { tree: insert(tree, found.parent.id, found.index + 1, copy), id: copy.id };
}
export const setStyle = (tree, id, styles) => edit(tree, id, (node) => ({ ...node, style: Object.fromEntries(Object.entries({ ...node.style, ...styles }).filter(([, value]) => value !== null && value !== '')) }));
export const setAttrs = (tree, id, attrs) => edit(tree, id, (node) => ({ ...node, attrs: Object.fromEntries(Object.entries({ ...node.attrs, ...attrs }).filter(([, value]) => value !== null)) }));

/** The words of a part: its only text, wherever it stands between icons. Null when it has none or several. */
export function wordsOf(node) { const texts = node.children.filter((child) => !isNode(child) && child.trim()); return texts.length === 1 ? texts[0].trim() : null; }
export const setWords = (tree, id, words) => edit(tree, id, (node) => { const at = node.children.findIndex((child) => !isNode(child) && child.trim()); return at < 0 ? node : { ...node, children: node.children.with(at, words) }; });

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const quote = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
export const styleText = (style) => Object.entries(style).map(([prop, value]) => `${prop}: ${value}`).join('; ');

/** The tree as it is drawn while building. Every element carries its id. */
export function toHtml(node) {
  if (!isNode(node)) return escape(node);
  const attrs = Object.entries(node.attrs).map(([name, value]) => ` ${name}="${quote(value)}"`).join(''), style = styleText(node.style);
  const open = `<${node.tag} data-rk="${node.id}"${node.box ? ` data-rk-box="${node.box}"` : ''}${attrs}${style ? ` style="${quote(style)}"` : ''}>`;
  return VOID.has(node.tag) ? open : `${open}${node.children.map(toHtml).join('')}</${node.tag}>`;
}
