import { asideOf } from './aside.js';
import { byId, idOf, isHtml, isInsideDrawing, isShown, linkOf, nameOf, scrollsSideways, styleOf } from './frame.js';

// Measures a page in its frame. What the numbers mean is decided in core/page.

const alpha = (color) => { const parts = color.match(/[\d.]+/g); return !parts ? 0 : parts.length > 3 ? Number(parts[3]) : 1; };
/** True when the box itself can be seen, not just the words in it. */
const isDrawn = (el) => { const css = styleOf(el); return alpha(css.backgroundColor) > 0.05 || css.backgroundImage !== 'none' || ['Top', 'Bottom'].every((side) => parseFloat(css[`border${side}Width`]) > 0 && alpha(css[`border${side}Color`]) > 0.05); };
const isMeasured = (el) => { if (!isHtml(el) || !isShown(el)) return false; const box = el.getBoundingClientRect(); return box.width >= 3 && box.height >= 3; };
/** A wrapper that can't be seen stands for the one thing in it. */
function face(el) {
  if (isDrawn(el) || /^(?:input|select|textarea|img|button)$/.test(el.localName)) return el;
  const inside = [...el.children].filter(isMeasured);
  return inside.length === 1 && ![...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()) ? face(inside[0]) : null;
}
const everything = (doc) => [...doc.body.querySelectorAll('*')].filter((el) => !isInsideDrawing(el) && !el.closest('pre, [inert]'));

/** The visible boxes of every parent, for compareNeighbours(). `src` says which boxes are built the same way. */
export function boxGroups(doc) {
  const parents = new Set(everything(doc).filter(isMeasured).map((el) => el.parentElement));
  return [...parents].map((parent) => [...parent.children].filter((el) => isMeasured(el) && !/absolute|fixed/.test(styleOf(el).position)).map(face).filter(Boolean).map((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { id: idOf(el), src: `${el.localName}.${el.className}`, label: nameOf(el), corner: parseFloat(styleOf(el).borderTopLeftRadius) || 0, box: { left, top, right, bottom } };
  })).filter((group) => group.length > 1);
}

/** Which colours the page uses, and where. */
export function colorUses(doc) {
  const uses = new Map();
  const add = (prop, color, el) => { const key = `${prop}|${color}`; if (!uses.has(key)) uses.set(key, { prop, color, ids: [] }); uses.get(key).ids.push(idOf(el)); };
  for (const el of everything(doc).filter(isMeasured)) {
    const css = styleOf(el);
    if ([...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim())) add('color', css.color, el);
    if (alpha(css.backgroundColor) === 1) add('background-color', css.backgroundColor, el);
    if (parseFloat(css.borderTopWidth) > 0 && alpha(css.borderTopColor) === 1) add('border-color', css.borderTopColor, el);
  }
  return [...uses.values()];
}

const FILLER = ' and a few more words that a real name or another language can bring along'.repeat(6);
const lineCount = (node) => { const range = node.ownerDocument.createRange(); range.selectNodeContents(node); return new Set([...range.getClientRects()].map((box) => Math.round(box.top / 4))).size; };

/** The part of the window in which an element can be seen, or null when people can scroll to the rest. */
function viewOf(el) {
  let left = 0, right = el.ownerDocument.defaultView.innerWidth;
  for (let node = el.parentElement; node && node !== el.ownerDocument.documentElement; node = node.parentElement) {
    const over = styleOf(node).overflowX;
    if (/auto|scroll/.test(over) && node.scrollWidth > node.clientWidth + 1) return null;
    if (over !== 'visible') { const box = node.getBoundingClientRect(); left = Math.max(left, box.left); right = Math.min(right, box.right); }
  }
  return { left, right };
}
export function isCut(el) { const view = viewOf(el), box = el.getBoundingClientRect(); return view ? box.right > view.right + 1.5 || box.left < view.left - 1.5 : false; }
const isClipping = (el) => { const css = styleOf(el); return !/visible|auto|scroll/.test(css.overflowX) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1; };

/** Parts that hold one piece of text on one line: names, titles, labels, buttons. */
export function shortTexts(doc) {
  const isAside = asideOf(doc.defaultView);
  return everything(doc).filter((el) => {
    if (!isMeasured(el) || el.matches('textarea, code, option') || el.closest('code')) return false;
    const nodes = [...el.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
    return nodes.length === 1 && !el.querySelector('br') && nodes[0].data.trim().length > 1 && nodes[0].data.trim().length <= 80 && lineCount(nodes[0]) === 1 && !(isCut(el) && isAside(el));
  });
}

/**
 * How many characters fit before something breaks: { id, link, text, length, limit, how, isCut, isControl, canWrap }.
 * `limit` is null when 300 still fit. The text is put back after every measurement.
 */
export function roomFor(el) {
  const node = [...el.childNodes].find((item) => item.nodeType === 3 && item.data.trim()), original = node.data, text = original.trim(), length = text.length;
  const around = [];
  for (let item = el, i = 0; item && i < 6; item = item.parentElement, i++) around.push(item);
  const wasClipping = around.map(isClipping);
  const base = { id: idOf(el), src: el.dataset.rkSrc || '', link: linkOf(el), text, length, isControl: Boolean(el.closest('button, a, [role=tab], [role=option]')), canWrap: styleOf(el).whiteSpace === 'nowrap' && !el.closest('button') };
  if (wasClipping[0] || isCut(el)) {
    let fits = length;
    while (fits > 1) { node.data = `${text.slice(0, fits - 1)}…`; if (!isClipping(el) && !isCut(el)) break; fits -= 1; }
    node.data = original;
    // When not even one letter can be seen, its length is not the reason.
    return fits > 1 ? { ...base, limit: fits - 1, how: 'cut', isCut: true } : { ...base, limit: null, how: '', isCut: false };
  }
  const near = around.slice(1).flatMap((parent) => [...parent.children].filter((other) => isHtml(other) && !other.contains(el) && isShown(other) && !isCut(other)));
  const breaks = (count) => {
    node.data = (text + FILLER).slice(0, count);
    if (around.some((item, i) => !wasClipping[i] && isClipping(item)) || isCut(el)) return 'cut';
    if (near.some(isCut)) return 'pushes';
    return lineCount(node) > 1 ? 'wraps' : '';
  };
  let low = length, high = 300, how = breaks(high);
  if (how) while (high - low > 1) { const middle = (low + high) >> 1, now = breaks(middle); if (now) { high = middle; how = now; } else low = middle; }
  node.data = original;
  return { ...base, limit: how ? low : null, how, isCut: false };
}

/** Makes every short text longer by a factor, to see what breaks. Returns how to put the words back. */
export function stretchTexts(doc, factor) {
  if (factor <= 1) return () => {};
  const steps = shortTexts(doc).map((el) => { const node = [...el.childNodes].find((item) => item.nodeType === 3 && item.data.trim()), before = node.data, text = before.trim(); node.data = (text + FILLER).slice(0, Math.round(text.length * factor)); return () => { node.data = before; }; });
  return () => steps.forEach((step) => step());
}

/** Parts that scripts put in their place, with all that is in them. A copy can't show how they look on a screen it was not made on. */
export const placedByScripts = (doc, follows = []) => new Set(follows.flatMap((id) => { const el = byId(doc, id); return el ? [el, ...el.querySelectorAll('[data-rk]')].map(idOf) : []; }));

const hiddenPart = (el) => { const view = viewOf(el), box = el.getBoundingClientRect(); return Math.round(Math.max(el.scrollWidth - el.clientWidth, view ? box.right - view.right : 0, view ? view.left - box.left : 0)); };

const CONTENT = 'img, video, picture, canvas, iframe, a, button, input, select, textarea';
/** Something that is only there to look nice, such as a soft light behind the page: no words, nothing to use, and out of the way of the rest. */
const isDecoration = (el) => !el.textContent.trim() && !el.matches(CONTENT) && !el.querySelector(CONTENT) && (/absolute|fixed/.test(styleOf(el).position) || styleOf(el).pointerEvents === 'none' || Boolean(el.closest('[aria-hidden="true"]')));

/** True for a part that somebody has put, moved or turned with a style of its own. Lying on another part is then meant to be. */
const isPlaced = (css) => /absolute|fixed|sticky/.test(css.position) || css.float !== 'none' || css.display === 'inline' || [css.transform, css.translate, css.rotate, css.scale].some((value) => value !== 'none')
  || /-\d/.test(css.margin) || (css.position === 'relative' && [css.top, css.left, css.right, css.bottom].some((value) => parseFloat(value)));

/** True for a part that stays where it is when the page moves, and for all that is in it. It can't make the page wider. */
const isPinned = (el) => { for (let node = el; node && node !== el.ownerDocument.body; node = node.parentElement) if (styleOf(node).position === 'fixed') return true; return false; };

/** What does not fit at the size the frame has now: { kind: 'past' | 'cut' | 'overlap', id, other, by, label }. */
export function breaksNow(doc) {
  const found = [], wide = doc.documentElement.clientWidth, all = everything(doc).filter(isMeasured), isAside = asideOf(doc.defaultView);
  const isMovable = scrollsSideways(doc.scrollingElement) && doc.scrollingElement.scrollWidth > wide + 1;
  const outside = all.filter((el) => { const box = el.getBoundingClientRect(); return box.right > wide + 1 && !/fixed/.test(styleOf(el).position) && ((isMovable && !isPinned(el)) || !(isDecoration(el) || isAside(el))) && viewOf(el) && Math.abs(viewOf(el).right - doc.defaultView.innerWidth) < 1; });
  for (const el of outside) if (!outside.includes(el.parentElement)) found.push({ kind: 'past', id: idOf(el), by: Math.round(el.getBoundingClientRect().right - wide), label: nameOf(el) });
  const holdsText = (el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
  const cut = all.filter((el) => (holdsText(el) || el.matches('button, input, select, textarea, img')) && ((isClipping(el) && holdsText(el)) || (isCut(el) && !isAside(el))) && !outside.some((other) => other.contains(el)));
  for (const el of cut) if (!cut.includes(el.parentElement)) found.push({ kind: 'cut', id: idOf(el), by: hiddenPart(el), label: nameOf(el), dots: styleOf(el).textOverflow === 'ellipsis' });
  for (const parent of new Set(all.map((el) => el.parentElement))) {
    const inside = [...parent.children].filter((el) => isMeasured(el) && !isPlaced(styleOf(el)));
    for (let i = 1; i < inside.length; i++) {
      if (styleOf(inside[i]).gridArea !== 'auto' && styleOf(inside[i]).gridArea === styleOf(inside[i - 1]).gridArea) continue; // stacked in one cell
      const a = inside[i - 1].getBoundingClientRect(), b = inside[i].getBoundingClientRect(), x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 3 && y > 3) found.push({ kind: 'overlap', id: idOf(inside[i]), other: idOf(inside[i - 1]), by: Math.round(Math.min(x, y)) });
    }
  }
  return found;
}

