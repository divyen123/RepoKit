import { element } from '../core/page/tree.js';
import { isHtml, isInsideDrawing, isShown, linkOf, nameOf, styleOf } from './frame.js';

// Finds the parts a page is made of, such as its buttons, fields and cards, so that a new page can be built from them.

const LOOK = ['font-size', 'font-family', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'background-image', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'padding-top', 'padding-left', 'padding-right', 'display', 'column-gap', 'text-transform', 'text-decoration-line', 'box-shadow', 'text-align', 'opacity'];
/** Styles that say the same in a shorter way when a part has to bring its look along. */
const WRITE = { 'border-top-width': 'border-width', 'border-top-color': 'border-color', 'border-top-left-radius': 'border-radius', 'column-gap': 'gap' };
const MOST = 70, BIGGEST = 220;
const SVG_CASE = new Map(['viewBox', 'preserveAspectRatio', 'gradientTransform', 'gradientUnits', 'clipPathUnits'].map((name) => [name.toLowerCase(), name]));

/** An element of the page as a tree, without everything RepoKit added to it. */
export function toTree(el) {
  const attrs = {}, node = element(isHtml(el) ? el.localName : el.tagName, attrs);
  for (const { name, value } of el.attributes) {
    if ((name.startsWith('data-rk') && name !== 'data-rk-file') || /^on/i.test(name) || /^(?:style|xmlns)$/.test(name) || (/^(?:id|for|aria-(?:controls|labelledby|describedby|activedescendant|owns))$/.test(name) && /[:«»]|^_r_|^\d/.test(value))) continue;
    attrs[SVG_CASE.get(name) || name] = name === 'class' ? value.trim().replace(/\s+/g, ' ') : value;
  }
  if (el.style) for (const prop of el.style) node.style[prop] = el.style.getPropertyValue(prop);
  const isWordy = [...el.childNodes].some((child) => child.nodeType === 3 && child.data.trim());
  if (isWordy && isHtml(el)) attrs['data-rk-link'] = linkOf(el); // so the new page knows which data stands here
  node.children = [...el.childNodes].flatMap((child) => (child.nodeType === 3 ? (child.data.trim() || (isWordy && child.data) ? [child.data.replace(/\s+/g, ' ')] : []) : child.nodeType === 1 && !/^(?:script|style|template)$/i.test(child.localName) ? [toTree(child)] : []));
  return node;
}

const inside = (el) => [el, ...el.querySelectorAll('*')].filter((item) => isHtml(item) && !item.closest('svg')).slice(0, 80);
// In a row or a grid the browser turns inline-flex into flex, which changes nothing about the look.
const lookOf = (el) => { const css = styleOf(el); return LOOK.map((prop) => (prop === 'display' ? css.display.replace(/^inline-/, '').replace(/^inline$/, 'block') : css.getPropertyValue(prop))); };
const differences = (want, el) => inside(el).flatMap((item, i) => { const now = lookOf(item); return LOOK.flatMap((prop, at) => (want[i] && now[at] !== want[i][at] ? [{ at: i, prop, value: want[i][at] }] : [])); });

const alpha = (color) => { const parts = color.match(/[\d.]+/g); return parts?.length > 3 ? Number(parts[3]) : 1; };
const isFilled = (css) => alpha(css.backgroundColor) > 0.05 || css.backgroundImage !== 'none';
const hasEdge = (css) => parseFloat(css.borderTopWidth) > 0 && parseFloat(css.borderLeftWidth) > 0 && alpha(css.borderTopColor) > 0.05;

export const GROUPS = ['Buttons', 'Fields', 'Titles', 'Texts', 'Links', 'Cards', 'Pictures', 'Tables', 'Sections'];
function groupOf(el) {
  const css = styleOf(el), box = el.getBoundingClientRect(), tag = el.localName;
  if (tag === 'button' || el.matches('[role="button"], input[type="submit"]')) return 'Buttons';
  if (tag === 'a') return isFilled(css) || hasEdge(css) ? 'Buttons' : el.children.length > 2 ? null : 'Links';
  if (tag === 'label') return el.querySelector('input, select, textarea') ? 'Fields' : null;
  if (el.matches('input:not([type="hidden"]), select, textarea')) return el.closest('label') ? null : 'Fields';
  if (/^h[1-6]$/.test(tag)) return 'Titles';
  if (tag === 'p' || tag === 'blockquote') return 'Texts';
  if (tag === 'img' || tag === 'video') return 'Pictures';
  if (tag === 'table') return 'Tables';
  if (/^(?:header|footer|nav|form|aside)$/.test(tag)) return 'Sections';
  if ((tag === 'article' || (hasEdge(css) && el.children.length > 1)) && box.width < 720 && box.height < 640 && box.height > 40) return 'Cards';
  return null;
}

/**
 * Some parts get their look from what is around them. This puts the part on an empty page, and when it looks different there,
 * wraps it into the nearest surroundings that bring the look back, or else writes the look onto the part.
 */
function keepLook(el, node, host) {
  const want = inside(el).map(lookOf), doc = el.ownerDocument;
  const isInRow = /flex|grid/.test(styleOf(el.parentElement).display);
  const test = (around, pins = []) => {
    const copy = el.cloneNode(true), copies = inside(copy), outer = doc.createElement('div');
    if (isInRow) outer.style.cssText = 'display:flex;align-items:flex-start';
    let last = outer;
    for (const { tag, name } of around) { const shell = doc.createElement(tag); shell.className = name; shell.style.display = 'contents'; last.append(shell); last = shell; }
    for (const { at, prop, value } of pins) copies[at].style.setProperty(prop, value);
    last.append(copy); host.replaceChildren(outer);
    return differences(want, copy);
  };
  // In a row it could take the room that was left. On a new page that would be a height.
  const css = styleOf(el);
  if (isInRow && (css.flexGrow !== '0' || !/^(?:auto|content)$/.test(css.flexBasis))) node.style.flex = '0 1 auto';
  const missing = test([]);
  if (!missing.length) return node;
  for (let parent = el.parentElement, i = 0; parent && parent !== doc.body && i < 5; parent = parent.parentElement, i++) {
    const tag = /^(?:ul|ol|table|tbody|tr|select)$/.test(parent.localName) ? 'div' : parent.localName;
    for (const name of [...[...parent.classList].slice(0, 6), parent.className]) if (name && typeof name === 'string' && !test([{ tag, name }]).length) return element(tag, { class: name }, [node], { style: { display: 'contents' } });
  }
  const nodes = []; const walk = (item) => { nodes.push(item); item.children.forEach((child) => { if (typeof child !== 'string' && child.tag !== 'svg') walk(child); }); };
  walk(node);
  // From the outside in, because what is inside takes over most of it.
  const pins = [];
  for (let left = missing, tries = 0; left.length && tries < 6; tries++) { const first = Math.min(...left.map(({ at }) => at)); pins.push(...left.filter(({ at }) => at === first)); left = test([], pins).filter(({ at }) => at > first); }
  for (const { at, prop, value } of pins) if (nodes[at]) nodes[at].style[WRITE[prop] || prop] = value;
  return node;
}

/** The class names that a form needs to look like the rest of the page. */
function findLook(doc) {
  const field = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="range"]):not([type="color"]):not([type="file"])', shown = (list) => [...list].filter(isShown);
  const classOf = (el) => el?.getAttribute('class') || '';
  const label = shown(doc.querySelectorAll('label')).find((el) => el.querySelector(field)), input = label?.querySelector(field) || shown(doc.querySelectorAll(field))[0], other = !label && input?.id ? doc.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  const buttons = shown(doc.querySelectorAll('button, input[type="submit"]')).filter((el) => isFilled(styleOf(el))), button = buttons.find((el) => el.type === 'submit') || buttons.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  return { isInside: Boolean(label) || !other, label: classOf(label || other), input: classOf(input), select: classOf(shown(doc.querySelectorAll('select'))[0]) || classOf(input), textarea: classOf(shown(doc.querySelectorAll('textarea'))[0]) || classOf(input), button: classOf(button) };
}

/** { parts: [{ id, group, name, node, width, height, count }], look }. The page itself stays as it is. */
export async function collectParts(doc, pace) {
  const host = doc.createElement('div'), seen = new Map(), parts = [];
  host.style.cssText = 'position:absolute;left:0;top:0;width:1200px';
  for (const el of doc.body.querySelectorAll('*')) {
    if (!isHtml(el) || isInsideDrawing(el) || !isShown(el)) continue;
    const box = el.getBoundingClientRect(), group = box.width >= 8 && box.height >= 6 && groupOf(el);
    if (!group || el.querySelectorAll('*').length > BIGGEST) continue;
    const key = `${group} ${el.localName} ${el.getAttribute('class') || ''} ${/Cards|Sections|Fields/.test(group) ? el.children.length : ''} ${el.getAttribute('type') || ''}`;
    if (seen.has(key)) { seen.get(key).count += 1; continue; }
    // Words are often much shorter than the line they stand on.
    const range = doc.createRange(); range.selectNodeContents(el);
    const wide = /Titles|Texts/.test(group) ? Math.min(box.width, range.getBoundingClientRect().width + 2) : box.width;
    const part = { id: `part ${parts.length}`, group, name: nameOf(el), el, width: Math.ceil(wide), height: Math.round(box.height), count: 1 };
    seen.set(key, part);
    if (parts.length < MOST) parts.push(part);
  }
  doc.body.append(host);
  try {
    for (const part of parts) { await pace(); part.node = keepLook(part.el, toTree(part.el), host); delete part.el; }
    host.replaceChildren();
    return { parts: parts.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || b.count - a.count), look: findLook(doc) };
  } finally { host.remove(); }
}

const OPEN = 'html,body{display:block!important;width:auto!important;height:auto!important;max-height:none!important;overflow:visible!important;position:static!important}';
/** An empty page with the styles of another one. `extra` is css for what is put into it. */
export function emptyFrom(html, extra = '') {
  const doc = new DOMParser().parseFromString(html, 'text/html'), attrs = (el) => [...el.attributes].filter(({ name }) => !name.startsWith('data-rk')).map(({ name, value }) => ` ${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
  const styles = [...doc.querySelectorAll('style')].map((style) => style.outerHTML).join('');
  return { before: `<html${attrs(doc.documentElement)}><head>${styles}<style data-rk-own>${OPEN}${extra}</style></head><body${attrs(doc.body)}>`, after: '</body></html>' };
}
