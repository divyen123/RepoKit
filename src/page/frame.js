import { KINDS } from '../core/page/names.js';
import { BARS_CSS } from '../core/page/widths.js';

// Shows a page inside a frame where nothing can run or load, and finds things in it.

// The first thing in the document, so it covers everything after it.
const RULES = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'";
// Everything stands still, in the state it has once its entrance is over. Then sizes can be measured. The first layer of a page wins
// against every other !important, so a project can't set anything going again.
const STILL = '@layer rk-still{*,*::before,*::after{transition:none!important;animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;caret-color:transparent!important;scroll-behavior:auto!important}}'
  // Chrome adds buttons to every video of a page that can't run scripts.
  + `video::-webkit-media-controls{display:none!important}${BARS_CSS}`;

/** `isOwn` is true for a page of the user's folder. */
export const frameHtml = (html, isOwn = false) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${RULES}">${isOwn ? '<meta name="referrer" content="no-referrer">' : ''}<style data-rk-own>${STILL}</style>${html}`;

/** Gives every element a number and scrolls everything to where it was. */
export function prepare(doc) {
  let next = 0;
  for (const el of doc.querySelectorAll('[data-rk]')) next = Math.max(next, Number(el.dataset.rk) + 1 || 0);
  for (const el of doc.querySelectorAll('*')) if (!el.hasAttribute('data-rk')) el.setAttribute('data-rk', next++);
  for (const el of doc.querySelectorAll('[data-rk-scroll]')) { const [top, left] = el.dataset.rkScroll.split(',').map(Number); el.scrollTop = top; el.scrollLeft = left; }
}

export const byId = (doc, id) => (id === null || id === undefined ? null : doc?.querySelector(`[data-rk="${CSS.escape(String(id))}"]`));
export const idOf = (el) => el?.getAttribute('data-rk') ?? null;
// Elements of a frame belong to the frame's own window, so `instanceof` can't be used on them.
export const isHtml = (el) => el?.namespaceURI === 'http://www.w3.org/1999/xhtml';
export const styleOf = (el, pseudo) => el.ownerDocument.defaultView.getComputedStyle(el, pseudo);
export const isShown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });

/** Drawings, code editors and the like count as one thing. */
export const isInsideDrawing = (el) => Boolean(el.parentElement?.closest('svg, canvas, .cm-editor, .monaco-editor, .react-flow__viewport'));

/** The same for all parts that are built the same way: one line of a component, or one class in plain HTML. */
export const linkOf = (el) => { const src = el.dataset?.rkSrc || ''; return el.dataset?.rkLink || (el.className && !/\.[cm]?[jt]sx?:/.test(src) ? `${el.localName}.${el.className}` : src || `${el.localName} ${idOf(el)}`); };

/** What people would call this part of the page. */
export function labelOf(el, length = 40) {
  const words = (value) => (value || '').trim().replace(/\s+/g, ' ');
  const text = words(el.getAttribute?.('aria-label')) || words(isHtml(el) ? el.innerText : '') || words(el.getAttribute?.('placeholder')) || words(el.getAttribute?.('alt')) || words(el.getAttribute?.('title'));
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}

export const kindOf = (el) => el.dataset?.rkName || (el.localName === 'label' && el.control ? 'Field' : KINDS[el.localName]) || (isHtml(el) && [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()) ? 'Text' : 'Box');
/** A box with several parts is called by the heading in it, not by all of its words. */
const headed = (el) => ((el.children.length > 1 || el.dataset?.rkBox) && !el.getAttribute('aria-label') && el.querySelector('h1, h2, h3, h4, h5, h6, legend, caption')) || el;
export const nameOf = (el) => { const about = headed(el), label = el.dataset?.rkBox && about === el ? '' : labelOf(about, 32); return el.dataset?.rkBox && !label ? kindOf(el) : label ? `${kindOf(el)} “${label}”` : `${kindOf(el)} <${el.localName}>`; };

/** A selector that finds exactly this element, short enough to read. */
export function selectorOf(el) {
  const doc = el.ownerDocument, parts = [];
  const isOnly = (selector) => { try { return doc.querySelectorAll(selector).length === 1; } catch { return false; } };
  for (let node = el; node && node !== doc.documentElement; node = node.parentElement) {
    if (node.id && isOnly(`#${CSS.escape(node.id)}`)) { parts.unshift(`#${CSS.escape(node.id)}`); break; }
    const classes = [...node.classList].filter((name) => /^[a-z][\w-]*$/i.test(name)).slice(0, 2).map((name) => `.${CSS.escape(name)}`).join('');
    let part = node.localName + classes;
    const twins = node.parentElement ? [...node.parentElement.children].filter((other) => other.matches(part)) : [node];
    if (twins.length > 1) part = `${node.localName}:nth-child(${[...node.parentElement.children].indexOf(node) + 1})`;
    parts.unshift(part);
    if (isOnly(parts.join(' > '))) break;
  }
  return parts.join(' > ');
}

/** The nearest thing around `el` that scrolls in this direction, or the page itself. */
export function scrollerOf(el, axis = 'Y') {
  for (let node = el; node && node !== el.ownerDocument.documentElement; node = node.parentElement) {
    const size = axis === 'Y' ? 'Height' : 'Width';
    if (/auto|scroll/.test(styleOf(node)[`overflow${axis}`]) && node[`scroll${size}`] > node[`client${size}`] + 1) return node;
  }
  return el.ownerDocument.scrollingElement;
}

/** Where the mark lies that shows how far down a page is, as styles, or null for a page that fits. Phones and tablets have no other one. */
export const scrollShare = (root) => (root.scrollHeight > root.clientHeight + 1 && styleOf(root).overflowY !== 'hidden' && styleOf(root.ownerDocument.body).overflowY !== 'hidden' ? { top: `${(root.scrollTop / root.scrollHeight) * 100}%`, height: `${(root.clientHeight / root.scrollHeight) * 100}%` } : null);

/** False when a page hides what sticks out at its sides. Then people can't scroll sideways, and neither may RepoKit. */
export function scrollsSideways(scroller) {
  const doc = scroller.ownerDocument, own = styleOf(scroller).overflowX;
  return !/hidden|clip/.test(scroller === doc.scrollingElement && own === 'visible' ? styleOf(doc.body).overflowX : own);
}

/** Scrolls whatever lies under `el`, the way a mouse wheel does. */
export function scrollBy(el, x, y) {
  if (!el) return;
  if (y) scrollerOf(el, 'Y').scrollTop += y;
  const wide = x ? scrollerOf(el, 'X') : null;
  if (wide && scrollsSideways(wide)) wide.scrollLeft += x;
}

/**
 * Scrolls until a part can be seen, `isMiddle` puts it in the middle. Only boxes that people can scroll themselves are moved.
 * scrollIntoView() also shifts boxes that hide what does not fit, and then the page looks and measures differently.
 */
export function reveal(el, isMiddle = true) {
  const root = el?.ownerDocument.scrollingElement, view = el?.ownerDocument.defaultView, around = [];
  if (!view) return;
  let node = el;
  for (; node && node !== root && styleOf(node).position !== 'fixed'; node = node.parentElement) if (node !== el && /auto|scroll/.test(styleOf(node).overflow) && (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1)) around.push(node);
  if (!node || node === root) around.push(root);
  // How far to go until `from`–`to` lies within `start`–`end`. Of something longer than that, the beginning is shown.
  function way(from, to, start, end, isCentred) {
    const room = end - start, size = to - from, gap = Math.min(16, room / 8);
    if (size + 2 * gap > room) return from - start - gap;
    if (isCentred) return from + size / 2 - (start + room / 2);
    return from < start + gap ? from - start - gap : to > end - gap ? to - end + gap : 0;
  }
  for (const scroller of around) {
    const box = el.getBoundingClientRect(), room = scroller === root ? { top: 0, left: 0, bottom: view.innerHeight, right: view.innerWidth } : scroller.getBoundingClientRect();
    scroller.scrollTop += way(box.top, box.bottom, room.top, room.bottom, isMiddle);
    if ((box.left < room.left || box.right > room.right) && scrollsSideways(scroller)) scroller.scrollLeft += way(box.left, box.right, room.left, room.right, false);
  }
}
