import { byId, idOf, isHtml, scrollerOf } from './frame.js';

// Keeps the same part of a page in view on several screens, where it lies at different heights. The last argument says
// how to find a part again: by its number in a copy, or by its way through the page in a running app.
const NUMBERS = { idOf, byId };

/** Where a page is scrolled to, told by the part near the top: { scroller, id, share, edge }. */
export function placeOf(doc, under, find = NUMBERS) {
  const root = doc.scrollingElement, scroller = under ? scrollerOf(under, 'Y') : root, view = doc.defaultView, isRoot = scroller === root;
  const box = isRoot ? { left: 0, top: 0, width: view.innerWidth, height: view.innerHeight } : scroller.getBoundingClientRect(), most = scroller.scrollHeight - scroller.clientHeight, base = { scroller: isRoot ? null : find.idOf(scroller) };
  if (scroller.scrollTop < 2) return { ...base, edge: 'top' };
  if (scroller.scrollTop > most - 2) return { ...base, edge: 'bottom' };
  const line = box.top + box.height * 0.3;
  let best = null;
  for (const el of scroller.querySelectorAll('*')) {
    if (!isHtml(el)) continue;
    const { top, bottom, height } = el.getBoundingClientRect();
    if (top <= line && bottom >= line && height > 8 && (!best || height < best.height) && !/fixed|sticky/.test(view.getComputedStyle(el).position)) best = { el, height, share: (line - top) / height };
  }
  return best ? { ...base, id: find.idOf(best.el), share: best.share } : { ...base, share: scroller.scrollTop / most, id: null };
}

export function goToPlace(doc, place, find = NUMBERS) {
  const scroller = place.scroller === null ? doc.scrollingElement : find.byId(doc, place.scroller);
  if (!scroller) return;
  const most = scroller.scrollHeight - scroller.clientHeight, el = place.id && find.byId(doc, place.id);
  if (place.edge) scroller.scrollTop = place.edge === 'top' ? 0 : most;
  else if (el && el.getBoundingClientRect().height) {
    const box = scroller === doc.scrollingElement ? { top: 0, height: doc.defaultView.innerHeight } : scroller.getBoundingClientRect(), rect = el.getBoundingClientRect();
    scroller.scrollTop += rect.top + rect.height * place.share - (box.top + box.height * 0.3);
  } else if (!place.id) scroller.scrollTop = most * place.share;
}
