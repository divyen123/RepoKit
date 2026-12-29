import { idOf, isHtml, isInsideDrawing, isShown, nameOf, reveal, styleOf } from '../frame.js';
import { callOf, firstThatWorks, isFlexChild, link } from './shared.js';

// Why a part with a high z-index still lies behind another one.

/** What makes an element a group of its own, in which its insides are sorted. Null when it is none. */
export function groupReason(el) {
  const css = styleOf(el);
  if (css.zIndex !== 'auto' && (css.position !== 'static' || isFlexChild(el))) return `z-index: ${css.zIndex}`;
  if (/fixed|sticky/.test(css.position)) return `position: ${css.position}`;
  if (css.opacity !== '1') return `opacity: ${css.opacity}`;
  for (const prop of ['transform', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter', 'perspective', 'clip-path', 'mask-image']) { const value = css.getPropertyValue(prop); if (value && value !== 'none') return `${prop}: ${value.length > 24 ? `${value.slice(0, 23)}…` : value}`; }
  if (css.mixBlendMode !== 'normal') return `mix-blend-mode: ${css.mixBlendMode}`;
  if (css.isolation === 'isolate') return 'isolation: isolate';
  if (/\b(?:transform|opacity|filter|z-index|perspective)\b/.test(css.willChange)) return `will-change: ${css.willChange}`;
  if (/layout|paint|strict|content/.test(css.contain)) return `contain: ${css.contain}`;
  return null;
}
const groupsOf = (el) => { const list = []; for (let node = el; node && node !== node.ownerDocument.documentElement; node = node.parentElement) if (groupReason(node)) list.unshift(node); return list; };
const levelOf = (el) => { const value = styleOf(el).zIndex; return value === 'auto' ? 0 : Number(value); };

/** What lies over an element, looked up at five points. */
function coveredBy(el) {
  const doc = el.ownerDocument, view = doc.defaultView, box = el.getBoundingClientRect(), found = [];
  let seen = 0;
  for (const [x, y] of [[0.5, 0.5], [0.08, 0.1], [0.92, 0.1], [0.08, 0.9], [0.92, 0.9]]) {
    const left = box.left + box.width * x, top = box.top + box.height * y;
    if (left < 0 || top < 0 || left >= view.innerWidth || top >= view.innerHeight) continue;
    const all = doc.elementsFromPoint(left, top), [over] = all;
    if (!all.some((node) => el.contains(node))) continue; // next to its round corners, or cut off there
    seen++;
    if (!el.contains(over) && !over.contains(el)) found.push(over);
  }
  return { seen, found };
}

/** Parts that let clicks through can cover something as well, so for the look-up everything takes clicks. */
export function withHits(doc, work) {
  const style = doc.createElement('style');
  style.setAttribute('data-rk-own', ''); style.textContent = '*{pointer-events:auto!important}';
  doc.head.append(style);
  try { return work(); } finally { style.remove(); }
}

/** Null when nothing is wrong and `isAsked` is off. */
export async function explainLayer(el, isAsked = false) {
  const doc = el.ownerDocument, name = nameOf(el), css = styleOf(el), root = doc.scrollingElement, was = [root.scrollLeft, root.scrollTop], own = css.zIndex;
  const base = { id: `layer ${idOf(el)}`, kind: 'layer', target: idOf(el), culprit: null, fix: null, isFine: false };
  if (own !== 'auto' && css.position === 'static' && !isFlexChild(el)) {
    const works = () => Boolean(groupReason(el));
    return { ...base, title: 'Its z-index does nothing', culprit: idOf(el), story: `z-index only works on parts with a position. ${name} has z-index: ${own}, but position: static.`, chain: [link(el.parentElement), link(el, `z-index: ${own}; position: static`, 'culprit')], fix: await firstThatWorks(doc, el, [[[el, 'position', 'relative']]], works) };
  }
  const look = () => withHits(doc, () => coveredBy(el)), away = () => { const box = el.getBoundingClientRect(); return box.top < 0 || box.bottom > doc.defaultView.innerHeight; };
  if (away()) reveal(el);
  try {
    const { seen, found } = look();
    if (!found.length) return isAsked && own !== 'auto' ? { ...base, isFine: true, title: 'Nothing covers it', story: `${name} can be seen completely, with z-index: ${own}.`, chain: [...groupsOf(el).slice(0, -1).map((node) => link(node, groupReason(node))), link(el, `z-index: ${own}`, 'target')] } : null;
    const over = found[0], mine = groupsOf(el), theirs = groupsOf(over);
    let at = 0;
    while (mine[at] && mine[at] === theirs[at]) at++;
    const inside = mine[at] || el, rival = theirs[at] || over, isOwn = inside === el, need = Math.max(levelOf(rival), 0) + 1;
    // Its number says that it belongs behind, or the number is not the reason: parts moved in 3D and open dialogs lie on top of any number.
    if (!isAsked && (own === 'auto' || Number(own) <= levelOf(rival) || (isOwn && levelOf(rival) < Number(own)))) return null;
    const chain = [...mine.slice(0, at).map((node) => link(node, groupReason(node))), ...(isOwn ? [] : [link(inside, groupReason(inside), 'culprit')]), link(el, `z-index: ${own}`, isOwn ? 'culprit' : 'target'), link(rival, theirs[at] ? groupReason(rival) : 'comes later on the page', 'rival')];
    const set = [[inside, 'z-index', String(need)], ...(styleOf(inside).position === 'static' && !isFlexChild(inside) ? [[inside, 'position', 'relative']] : [])], works = () => look().found.length === 0;
    const story = isOwn && own !== 'auto' && levelOf(rival) < Number(own) ? `${nameOf(rival)} lies on it although its number is smaller. That happens with parts that are moved in 3D, and with open dialogs.` : isOwn ? `${nameOf(rival)} lies on ${found.length === seen ? 'it' : 'a part of it'}, because ${levelOf(rival)} is ${levelOf(rival) > levelOf(el) ? 'more than' : 'not less than'} ${own === 'auto' ? 'no z-index' : own}.`
      : `The ${own} only counts inside of ${callOf(inside)}, which is a group of its own because of ${groupReason(inside)}. The whole group lies behind ${callOf(rival)}${levelOf(rival) ? `, which has ${levelOf(rival)}` : ''}.`;
    return { ...base, title: `It lies behind ${callOf(rival)}`, culprit: idOf(inside), rival: idOf(rival), story, chain, fix: await firstThatWorks(doc, el, [set], works) };
  } finally { [root.scrollLeft, root.scrollTop] = was; }
}

export const findLayered = (doc) => [...doc.body.querySelectorAll('*')].filter((el) => isHtml(el) && !isInsideDrawing(el) && styleOf(el).zIndex !== 'auto' && isShown(el) && el.getBoundingClientRect().width > 4 && el.getBoundingClientRect().height > 4);
