import { drawnAttrs } from '../core/page/tree.js';
import { byId, styleOf } from './frame.js';

// Draws the page that is being built. Only what an edit has changed is drawn again, so that pictures do not flash and nothing jumps.

const SVG = 'http://www.w3.org/2000/svg', drawn = new WeakMap(); // document -> { id: node } as they were drawn last

/** Not through innerHTML: a browser that reads HTML puts some parts in another place, and here they have to stay where they were put. */
function dress(el, node) {
  const attrs = drawnAttrs(node);
  for (const { name } of [...el.attributes]) if (!(name in attrs)) el.removeAttribute(name);
  for (const [name, value] of Object.entries(attrs)) {
    // Some frameworks use names such as `@click`, which only a parser accepts. Nothing of them can be seen.
    if (el.getAttribute(name) !== String(value)) try { if (name.startsWith('xlink:')) el.setAttributeNS('http://www.w3.org/1999/xlink', name, value); else el.setAttribute(name, value); } catch { /* not needed here */ }
  }
}
export function make(doc, node, isDrawing = false) {
  const isSvg = isDrawing || node.tag === 'svg', el = isSvg ? doc.createElementNS(SVG, node.tag) : doc.createElement(node.tag);
  dress(el, node);
  el.append(...node.children.map((child) => (typeof child === 'string' ? child : make(doc, child, isSvg && node.tag !== 'foreignObject'))));
  return el;
}

export function draw(doc, host, tree) {
  const old = drawn.get(doc) || {}, now = {};
  const note = (node) => { now[node.id] = node; for (const child of node.children) if (typeof child !== 'string') note(child); };
  function show(node, isDrawing) {
    const was = old[node.id], el = was?.tag === node.tag ? byId(doc, node.id) : null;
    if (!el) return make(doc, node, isDrawing);
    if (node === was) return el;
    dress(el, node);
    if (node.children === was.children) return el;
    const isSvg = isDrawing || node.tag === 'svg', isSame = node.children.length === was.children.length && node.children.every((child, i) => (typeof child === 'string' ? child === was.children[i] : child.id === was.children[i].id && child.tag === was.children[i].tag)), next = node.children.map((child) => (typeof child === 'string' ? child : show(child, isSvg)));
    if (!isSame) el.replaceChildren(...next);
    return el;
  }
  const el = show(tree, false);
  if (el.parentNode !== host || host.childNodes.length > 1) host.replaceChildren(el);
  // A page that makes itself smaller ends before its window does. The rest gets the same colour.
  doc.documentElement.style.setProperty('background-color', el.style.backgroundColor && styleOf(el).backgroundColor, 'important');
  note(tree);
  drawn.set(doc, now);
}
