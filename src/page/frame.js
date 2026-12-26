// Shows a page inside a frame where nothing can run or load, and finds things in it.

// The first thing in the document, so it covers everything after it.
const RULES = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:";
// Everything stands still, in the state it has once its entrance is over. Then sizes can be measured.
const STILL = '*,*::before,*::after{transition:none!important;animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;caret-color:transparent!important;scroll-behavior:auto!important}';

export const frameHtml = (html) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${RULES}"><style data-rk-own>${STILL}</style>${html}`;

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

const KINDS = { button: 'Button', a: 'Link', input: 'Field', select: 'Menu', textarea: 'Text field', img: 'Picture', svg: 'Drawing', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main part', aside: 'Side part', section: 'Section', article: 'Card', form: 'Form', table: 'Table', ul: 'List', ol: 'List', li: 'List item', label: 'Label', p: 'Paragraph', h1: 'Title', h2: 'Heading', h3: 'Heading', h4: 'Heading', body: 'Page', video: 'Video', canvas: 'Drawing' };
export const kindOf = (el) => KINDS[el.localName] || (isHtml(el) && [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()) ? 'Text' : 'Box');
/** A box with several parts is called by the heading in it, not by all of its words. */
const headed = (el) => (el.children.length > 1 && !el.getAttribute('aria-label') && el.querySelector('h1, h2, h3, h4, h5, h6, legend, caption')) || el;
export const nameOf = (el) => { if (el.dataset?.rkBox) return { row: 'Row', column: el.localName === 'form' ? 'Form' : 'Column' }[el.dataset.rkBox]; const label = labelOf(headed(el), 32); return label ? `${kindOf(el)} “${label}”` : `${kindOf(el)} <${el.localName}>`; };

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
