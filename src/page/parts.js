import { colorText, contrast, inkFor } from '../core/page/contrast.js';
import { coreOf, element, fresh } from '../core/page/tree.js';
import { hasPaper, inkOf, isUnseen, paperOf, toneOf } from './colors.js';
import { isHtml, isInsideDrawing, isShown, linkOf, nameOf, styleOf } from './frame.js';

// Finds the parts a page is made of, such as its buttons, fields and cards, so that a new page can be built from them.

const LOOK = ['font-size', 'font-family', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'background-image', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right', 'display', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'grid-template-columns', 'column-gap', 'text-transform', 'text-decoration-line', 'box-shadow', 'text-align', 'opacity'];
/** Styles that say the same in a shorter way when a part has to bring its look along. */
const WRITE = { 'border-top-width': 'border-width', 'border-top-color': 'border-color', 'border-top-left-radius': 'border-radius', 'column-gap': 'gap' };
const MOST = 70, BIGGEST = 220;
const SVG_CASE = new Map(['viewBox', 'preserveAspectRatio', 'gradientTransform', 'gradientUnits', 'clipPathUnits'].map((name) => [name.toLowerCase(), name]));

/**
 * An element of the page as a tree, without everything RepoKit added to it. `loose` are elements that do not belong to it, such as an open
 * menu. They are marked, and withoutLoose() takes them out once nothing counts the elements any more.
 */
export function toTree(el, loose) {
  const attrs = {}, node = element(isHtml(el) ? el.localName : el.tagName, attrs, [], loose?.has(el) ? { isLoose: true } : {});
  for (const { name, value } of el.attributes) {
    if ((name.startsWith('data-rk') && name !== 'data-rk-file') || /^on/i.test(name) || /^(?:style|xmlns)$/.test(name) || (/^(?:id|for|aria-(?:controls|labelledby|describedby|activedescendant|owns))$/.test(name) && /[:«»]|^_r_|^\d/.test(value))) continue;
    attrs[SVG_CASE.get(name) || name] = name === 'class' ? value.trim().replace(/\s+/g, ' ') : value;
  }
  if (el.style) for (const prop of el.style) node.style[prop] = el.style.getPropertyValue(prop);
  const isWordy = [...el.childNodes].some((child) => child.nodeType === 3 && child.data.trim());
  if (isWordy && isHtml(el)) attrs['data-rk-link'] = linkOf(el); // so the new page knows which data stands here
  node.children = [...el.childNodes].flatMap((child) => (child.nodeType === 3 ? (child.data.trim() || (isWordy && child.data) ? [child.data.replace(/\s+/g, ' ')] : []) : child.nodeType === 1 && !/^(?:script|style|template)$/i.test(child.localName) ? [toTree(child, loose)] : []));
  return node;
}
const withoutLoose = (node) => ({ ...node, children: node.children.flatMap((child) => (typeof child === 'string' ? [child] : child.isLoose ? [] : [withoutLoose(child)])) });
/** Menus and notes that are open: they lie over the page, and mostly outside of the part. */
function looseIn(el) {
  const { bottom, right } = el.getBoundingClientRect();
  return new Set([...el.querySelectorAll('*')].filter((item) => { if (!isHtml(item) || !/^(?:absolute|fixed)$/.test(styleOf(item).position) || !item.textContent.trim()) return false; const box = item.getBoundingClientRect(); return box.top + box.height / 2 > bottom || box.left + box.width / 2 > right; }));
}

const inside = (el) => [el, ...el.querySelectorAll('*')].filter((item) => isHtml(item) && !item.closest('svg')).slice(0, 80);
const isPicture = (el) => /^(?:img|video|canvas)$/.test(el.localName);
/** Columns as shares of the room, so that they fit on every screen. */
const columnsOf = (css) => { const sizes = css.gridTemplateColumns.match(/[\d.]+px/g)?.map(parseFloat) || []; return sizes.length < 2 ? '' : new Set(sizes.map(Math.round)).size === 1 ? `repeat(${sizes.length}, minmax(0, 1fr))` : sizes.map((size) => `minmax(0, ${Math.round(size)}fr)`).join(' '); };
/** What people press or fill in has a height of its own, which often comes from what is around it. */
const isPressed = (el, css) => el.matches('button, select, [role="button"], input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"])') || (el.localName === 'a' && (isFilled(css) || hasEdge(css)));
/** How an element looks: the values of LOOK. For a picture also its size, and for a button its height. */
function lookOf(el) {
  const css = styleOf(el), isBox = /flex|grid/.test(css.display), box = isPicture(el) && el.getBoundingClientRect();
  // In a row or a grid the browser turns inline-flex into flex, which changes nothing about the look.
  const values = LOOK.map((prop) => (prop === 'display' ? css.display.replace(/^inline-/, '').replace(/^inline$/, 'block') : prop === 'grid-template-columns' ? (/grid/.test(css.display) ? columnsOf(css) : '') : /^(?:flex|justify|align)-/.test(prop) && !isBox ? '' : css.getPropertyValue(prop)));
  return { values, size: box && [box.width, box.height], tall: isPressed(el, css) ? el.offsetHeight : 0 };
}
const isFar = (one, other) => Math.max(one, other) > 8 && Math.max(one, other) > Math.min(one, other) * 1.25;
/** What is not the same as before. Words by themselves stand left or in the middle as their new place wants it. */
function differences(want, el, isWords) {
  return inside(el).flatMap((item, i) => {
    if (!want[i]) return [];
    const { values, size, tall } = lookOf(item), old = want[i], [width, height] = old.size || [], css = styleOf(item);
    const around = css.boxSizing === 'border-box' ? 0 : ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'].reduce((sum, prop) => sum + parseFloat(css.getPropertyValue(prop)), 0);
    return [
      ...LOOK.flatMap((prop, at) => (values[at] !== old.values[at] && (old.values[at] || prop !== 'grid-template-columns') && !(isWords && i === 0 && prop === 'text-align') ? [{ at: i, prop, value: old.values[at] || 'none' }] : [])),
      ...(tall && old.tall > tall + 1 && old.tall < 100 ? [{ at: i, prop: 'min-height', value: `${Math.round(old.tall - around)}px` }] : []),
      ...(size && old.size && width > 0 && size.some((value, k) => isFar(value, old.size[k])) ? [['width', `${Math.round(width)}px`], ['max-width', '100%'], ['height', 'auto'], ['aspect-ratio', `${Math.round(width)} / ${Math.round(height)}`], ['object-fit', css.objectFit === 'contain' ? 'contain' : 'cover']].map(([prop, value]) => ({ at: i, prop, value })) : []),
    ];
  });
}

const alpha = (color) => { const parts = color.match(/[\d.]+/g); return parts?.length > 3 ? Number(parts[3]) : 1; };
const isFilled = (css) => alpha(css.backgroundColor) > 0.05 || css.backgroundImage !== 'none';
const hasEdge = (css) => parseFloat(css.borderTopWidth) > 0 && parseFloat(css.borderLeftWidth) > 0 && alpha(css.borderTopColor) > 0.05;
/** A box with an edge that holds one field, and maybe a sign or a small button. */
const isFieldBox = (el) => Boolean(el.querySelector(':scope > input:not([type="hidden"]), :scope > select, :scope > textarea')) && hasEdge(styleOf(el)) && el.getBoundingClientRect().height < 90;

export const GROUPS = ['Buttons', 'Fields', 'Titles', 'Texts', 'Links', 'Cards', 'Pictures', 'Tables', 'Sections'];
function groupOf(el) {
  const css = styleOf(el), box = el.getBoundingClientRect(), tag = el.localName;
  // A picture that can be pressed is a picture.
  if (/^(?:button|a)$/.test(tag) && !el.textContent.trim() && [...el.querySelectorAll('img, video')].some((item) => { const own = item.getBoundingClientRect(); return own.width > 60 && own.width * own.height > box.width * box.height * 0.5; })) return 'Pictures';
  if (tag === 'button' || el.matches('[role="button"], input[type="submit"]')) return 'Buttons';
  if (tag === 'a') return isFilled(css) || hasEdge(css) ? 'Buttons' : el.children.length > 2 ? null : 'Links';
  if (tag === 'label') return el.querySelector('input, select, textarea') ? 'Fields' : null;
  if (el.matches('input:not([type="hidden"]), select, textarea')) return el.closest('label') || isFieldBox(el.parentElement) ? null : 'Fields';
  if (isFieldBox(el)) return el.closest('label') ? null : 'Fields';
  if (/^h[1-6]$/.test(tag)) return 'Titles';
  if (tag === 'p' || tag === 'blockquote') return 'Texts';
  if (tag === 'img' || tag === 'video') return 'Pictures';
  if (tag === 'table') return 'Tables';
  if (/^(?:header|footer|nav|form|aside)$/.test(tag) || (tag === 'section' && box.height > 40)) return 'Sections';
  if ((tag === 'article' || (hasEdge(css) && el.children.length > 1)) && box.width < 720 && box.height < 640 && box.height > 40) return 'Cards';
  return null;
}

/**
 * Some parts get their look from what is around them. This puts the part on an empty page, and when it looks different there,
 * wraps it into the nearest surroundings that bring the look back, or else writes the look onto the part. Gives { node, bare }: `bare` is the
 * part without such surroundings, for words that will say something else.
 */
function keepLook(el, node, host, isWords) {
  const want = inside(el).map(lookOf), doc = el.ownerDocument, { width } = el.getBoundingClientRect();
  const isInRow = /flex|grid/.test(styleOf(el.parentElement).display);
  const test = (around, pins = []) => {
    const copy = el.cloneNode(true), copies = inside(copy), outer = doc.createElement('div');
    outer.style.cssText = `width:${width}px;${isInRow ? 'display:flex;align-items:flex-start' : ''}`;
    let last = outer;
    for (const { tag, name } of around) { const shell = doc.createElement(tag); shell.className = name; shell.style.display = 'contents'; last.append(shell); last = shell; }
    for (const { at, prop, value } of pins) copies[at].style.setProperty(prop, value, 'important');
    last.append(copy); host.replaceChildren(outer);
    return differences(want, copy, isWords);
  };
  // In a row it could take the room that was left. On a new page that would be a height. And a part that lies in the middle by its margins
  // would become as narrow as its words in a column.
  const css = styleOf(el);
  if (!isInRow && css.display !== 'inline' && el.computedStyleMap?.().get('margin-left')?.value === 'auto') node.style.width ??= '100%';
  if (isInRow && (css.flexGrow !== '0' || !/^(?:auto|content)$/.test(css.flexBasis))) node.style.flex = '0 1 auto';
  // What lay over the page or was moved would do so on the new page as well, and cover other parts. Only headers may.
  if (/^(?:absolute|fixed)$/.test(css.position)) {
    if (el.localName !== 'header') Object.assign(node.style, { position: 'relative', inset: 'auto' });
    // A header or footer that floats away from the edges keeps that distance, also where it does not float.
    const { left, right: end, top, bottom } = el.getBoundingClientRect(), view = el.ownerDocument.defaultView, far = Math.round(Math.min(left, view.innerWidth - end)), near = Math.round(el.localName === 'header' ? top : view.innerHeight - bottom);
    if (/^(?:header|footer)$/.test(el.localName) && far >= 8 && far < 120) Object.assign(node.style, { position: 'relative', inset: 'auto', width: 'auto', padding: `${Math.max(8, Math.min(40, near))}px ${far}px` });
  }
  const [,,,, right = 0, down = 0] = css.transform.match(/^matrix\(/) ? css.transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number) : [];
  if (Math.abs(right) > 8 || Math.abs(down) > 8) node.style.transform = 'none';
  for (const side of ['top', 'right', 'bottom', 'left']) if (parseFloat(css.getPropertyValue(`margin-${side}`)) < 0) node.style[`margin-${side}`] = '0';
  const missing = test([]);
  if (!missing.length) return { node };
  for (let parent = el.parentElement, i = 0; parent && parent !== doc.body && i < 5; parent = parent.parentElement, i++) {
    const tag = /^(?:ul|ol|table|tbody|tr|select)$/.test(parent.localName) ? 'div' : parent.localName;
    for (const name of [...[...parent.classList].slice(0, 6), parent.className]) if (name && typeof name === 'string' && !test([{ tag, name }]).length) return { node: element(tag, { class: name }, [node], { style: { display: 'contents' } }), bare: isWords ? pinned() : null };
  }
  return { node: pinned() };

  function pinned() {
    const copy = fresh(node), nodes = [], pins = [], walk = (item) => { nodes.push(item); item.children.forEach((child) => { if (typeof child !== 'string' && child.tag !== 'svg') walk(child); }); };
    walk(copy);
    // From the outside in, because what is inside takes over most of it.
    for (let left = missing, tries = 0; left.length && tries < 6; tries++) { const first = Math.min(...left.map(({ at }) => at)); pins.push(...left.filter(({ at }) => at === first)); left = test([], pins).filter(({ at }) => at > first); }
    for (const { at, prop, value } of pins) if (nodes[at]) nodes[at].style = { ...nodes[at].style, [WRITE[prop] || prop]: written(prop, value, parseFloat(want[at].values[0]), doc.defaultView.innerWidth) };
    return copy;
  }
}
/** Big words get smaller on small screens, and the space between lines and letters goes with them. */
function written(prop, value, size, width) {
  if (prop === 'font-size' && size > 40) return `clamp(${Math.round(Math.max(26, size * 0.45))}px, ${Math.round((size / width) * 1000) / 10}vw, ${size}px)`;
  if (prop === 'line-height' && value.endsWith('px')) return String(Math.round((parseFloat(value) / size) * 100) / 100);
  return prop === 'letter-spacing' && value.endsWith('px') ? `${Math.round((parseFloat(value) / size) * 1000) / 1000}em` : value;
}
/** Whether a button takes more room than its words need, because it had to fill a box. */
function fills(el, host) {
  const copy = el.cloneNode(true), outer = el.ownerDocument.createElement('div');
  outer.style.cssText = 'display:flex;align-items:flex-start;width:1200px';
  outer.append(copy); host.replaceChildren(outer);
  const { width } = copy.getBoundingClientRect();
  copy.style.setProperty('width', 'max-content', 'important');
  return width > copy.getBoundingClientRect().width * 1.1;
}

/**
 * The background that the whole page stands on, when it does not come from the page itself but from a box around everything, as in many
 * React apps. A new page needs it too, or it would be white.
 */
function groundOf(doc) {
  const { innerWidth: width, innerHeight: height } = doc.defaultView;
  const all = [...doc.body.querySelectorAll('*')].filter((el) => { if (!isHtml(el) || !el.children.length) return false; const box = el.getBoundingClientRect(); return box.width >= width * 0.95 && box.height >= height * 0.9 && box.top <= 1 && isShown(el); });
  const el = all.find((item) => alpha(styleOf(item).backgroundColor) > 0.9 || /gradient/.test(styleOf(item).backgroundImage));
  if (!el) return {};
  const css = styleOf(el), image = /gradient/.test(css.backgroundImage) && !/url\(/.test(css.backgroundImage) ? css.backgroundImage : '';
  return { 'min-height': '100vh', ...(alpha(css.backgroundColor) > 0.05 ? { 'background-color': css.backgroundColor } : {}), ...(image ? { 'background-image': image } : {}), ...(css.color === styleOf(doc.body).color ? {} : { color: css.color }) };
}

/**
 * Where new parts will stand: { ground, paper, ink }. `paper` is the colour behind them and `ink` one that can be read on it. Apps often give
 * every text its own colour, so the page itself may have one that nobody can read.
 */
function findGround(doc) {
  const ground = groundOf(doc), el = doc.createElement('div');
  Object.assign(el.style, { position: 'absolute', backgroundColor: ground['background-color'] || '', backgroundImage: ground['background-image'] || '', color: ground.color || '' });
  el.textContent = '.';
  doc.body.append(el);
  const paper = paperOf(el), own = inkOf(el), texts = [...doc.body.querySelectorAll('p, h1, h2, h3, li')].filter(isShown).slice(0, 40).map(inkOf), ink = !paper || contrast(own, paper) >= 4.5 ? own : inkFor(paper, texts);
  el.remove();
  return { ground: ink === own ? ground : { ...ground, color: colorText(ink) }, paper, ink };
}

/** The class names that a form needs to look like the rest of the page. */
function findLook(doc) {
  const field = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="range"]):not([type="color"]):not([type="file"])', shown = (list) => [...list].filter(isShown);
  const classOf = (el) => el?.getAttribute('class') || '';
  const label = shown(doc.querySelectorAll('label')).find((el) => el.querySelector(field)), input = label?.querySelector(field) || shown(doc.querySelectorAll(field))[0], other = !label && input?.id ? doc.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  const buttons = shown(doc.querySelectorAll('button, input[type="submit"]')).filter(hasPaper), button = buttons.find((el) => el.getAttribute('type') === 'submit') || buttons.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  // In a row a field shares the room with others. Below each other that would be its height.
  const css = label && styleOf(label), labelStyle = css && (css.flexGrow !== '0' || !/^(?:auto|content)$/.test(css.flexBasis)) ? { flex: '0 1 auto' } : {};
  return { isInside: Boolean(label) || !other, label: classOf(label || other), labelStyle, input: classOf(input), select: classOf(shown(doc.querySelectorAll('select'))[0]) || classOf(input), textarea: classOf(shown(doc.querySelectorAll('textarea'))[0]) || classOf(input), button: classOf(button), labelInk: (label || other) && inkOf(label || other) };
}

/**
 * { parts: [{ id, group, name, node, width, height, count, ink, tone, paper, behind, isWide }], look }. The page itself stays as it is. `ink` is
 * the colour of the words of a part and `tone` the one that new words in it would get. `paper` is its own background, if it has one, and
 * `behind` what it stands on. `bare` is the part without the surroundings that its look came from. `isWide` is for buttons that fill their
 * box, `isFramed` for those with a line around them, `isTight` for those without space beside their words, `corners` is how round they are, `canGrow` for those that can get higher and keep their words in the middle, `isApart` for those with space outside, `isFaint` for parts that are half see-through, `isBody` for texts in a size and a way that can be read, and `isBare` and `isTall` for
 * cards without space inside and with a height of their own.
 */
export async function collectParts(doc, pace) {
  // The user can leave Page Builder between the frame loading and this scan starting.
  await pace();
  // A button that waits until something is filled in looks pale. On a new page it is ready.
  const waiting = [...doc.querySelectorAll('[disabled], [aria-disabled="true"]')].map((el) => { const name = el.hasAttribute('disabled') ? 'disabled' : 'aria-disabled'; return [el, name, el.getAttribute(name)]; });
  for (const [el, name] of waiting) el.removeAttribute(name);
  const host = doc.createElement('div'), seen = new Map(), parts = [], place = findGround(doc);
  host.style.cssText = 'position:absolute;left:0;top:0;width:1200px';
  for (const el of doc.body.querySelectorAll('*')) {
    if (!isHtml(el) || isInsideDrawing(el) || !isShown(el)) continue;
    const box = el.getBoundingClientRect(), group = box.width >= 8 && box.height >= 6 && groupOf(el);
    if (!group || el.querySelectorAll('*').length > BIGGEST) continue;
    const key = `${group} ${el.localName} ${el.getAttribute('class') || ''} ${/Cards|Sections|Fields/.test(group) ? el.children.length : ''} ${el.getAttribute('type') || ''}`;
    if (seen.has(key)) { seen.get(key).count += 1; continue; }
    if (/Titles|Texts|Links|Buttons/.test(group) && isUnseen(el)) continue;
    // Words are often much shorter than the line they stand on.
    const range = doc.createRange(); range.selectNodeContents(el);
    const wide = /Titles|Texts/.test(group) ? Math.min(box.width, range.getBoundingClientRect().width + 2) : box.width;
    const part = { id: `part ${parts.length}`, group, name: nameOf(el), el, width: Math.ceil(wide), height: Math.round(box.height), count: 1, ink: inkOf(el), tone: toneOf(el), paper: hasPaper(el) ? paperOf(el) : null, behind: paperOf(el.parentElement) };
    seen.set(key, part);
    if (parts.length < MOST) parts.push(part);
  }
  doc.body.append(host);
  try {
    for (const part of parts) {
      await pace();
      const { el, group, ink, paper } = part, node = toTree(el, looseIn(el)), css = styleOf(el), behind = group === 'Sections' && !paper && part.behind;
      // Something with a background of its own keeps the colour of its words. Bare words take the one of the new page.
      host.style.color = paper ? place.ground.color || '' : '';
      // A section that could not be read on the new page brings along what it stood on.
      if (behind && ink && place.paper && contrast(ink, place.paper) < 3 && contrast(ink, behind) >= 3) node.style['background-color'] = colorText(behind);
      const isWords = /Titles|Texts|Links|Buttons/.test(group), kept = keepLook(el, node, host, isWords);
      part.node = withoutLoose(kept.node);
      if (kept.bare) part.bare = withoutLoose(kept.bare);
      Object.assign(part, group === 'Buttons' ? { isWide: fills(el, host), isFramed: hasEdge(css), isTight: parseFloat(css.paddingLeft) < 8, corners: css.borderTopLeftRadius, canGrow: el.computedStyleMap?.().get('height')?.value === 'auto' && (el.localName === 'button' || (/flex|grid/.test(css.display) && css.alignItems === 'center')), isApart: ['top', 'right', 'bottom', 'left'].some((side) => parseFloat(css.getPropertyValue(`margin-${side}`)) !== 0) } : group === 'Texts' ? { isBody: css.textTransform === 'none' && parseFloat(css.fontSize) >= 13 && !(parseFloat(css.letterSpacing) > 1.2) && el.textContent.trim().length > 24 } : group === 'Cards' ? { isBare: Math.min(parseFloat(css.paddingLeft), parseFloat(css.paddingTop)) < 6, isTall: parseFloat(css.minHeight) > 80 } : {}, Number(css.opacity) < 0.9 ? { isFaint: true } : {});
      const core = coreOf(part.node);
      core.group = group;
      // A header that lies over the page needs room there.
      if (el.localName === 'header' && /^(?:absolute|fixed)$/.test(css.position)) { const box = el.getBoundingClientRect(); core.clear = Math.ceil(box.top + el.ownerDocument.defaultView.scrollY + box.height); }
      delete part.el;
    }
    host.replaceChildren();
    return { parts: parts.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || b.count - a.count), look: { ...findLook(doc), ...place } };
  } finally { host.remove(); for (const [el, name, value] of waiting) el.setAttribute(name, value); }
}

const OPEN = 'html,body,[data-rk-host]{display:block!important;height:auto!important;max-height:none!important;overflow:visible!important;position:static!important}html,body{width:auto!important}';
/**
 * An empty page with the styles of another one. `extra` is css for what is put into it. An app lies in one element of its page, such as
 * `#root`, which passes styles on, so that one is there too.
 */
export const hostOf = (doc) => doc.querySelector('[data-rk-host]') || doc.body;
export function emptyFrom(html, extra = '') {
  const doc = new DOMParser().parseFromString(html, 'text/html'), attrs = (el) => [...el.attributes].filter(({ name }) => !name.startsWith('data-rk')).map(({ name, value }) => ` ${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
  const styles = [...doc.querySelectorAll('style')].map((style) => style.outerHTML).join('');
  const app = [...doc.body.children].find((el) => /^(?:root|app|__next|__nuxt|svelte|main-app)$/i.test(el.id));
  return { before: `<html${attrs(doc.documentElement)}><head>${styles}<style data-rk-own>${OPEN}${extra}</style></head><body${attrs(doc.body)}>${app ? `<div${attrs(app)} data-rk-host>` : ''}`, after: `${app ? '</div>' : ''}</body></html>` };
}
