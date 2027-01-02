import { breakpointCollector } from '../core/page/breakpoints.js';
import { asideOf } from './aside.js';
import { syncChanges } from './changes.js';
import { idOf, nameOf } from './frame.js';
import { localizeCopy } from './localization.js';
import { placedByScripts } from './measure.js';
import { scanPage } from './overflow.js';

// A pinned control can sit behind the keyboard even if horizontal overflow is zero.
function pinnedControls(doc, height) {
  const win = doc.defaultView, found = [];
  for (const el of doc.querySelectorAll('button, input, textarea, select, a[href], [role="button"]')) {
    const rect = el.getBoundingClientRect();
    if (rect.height < 1 || rect.width < 1 || (rect.bottom <= height + 1 && rect.top >= -1) ||
      rect.right <= 0 || rect.left >= win.innerWidth || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    let parent = el;
    while (parent && win.getComputedStyle(parent).position !== 'fixed') parent = parent.parentElement;
    if (!parent || parent.closest('[data-rk-own]')) continue;
    const id = idOf(el);
    found.push({ id, name: nameOf(el), kind: 'cropped', by: Math.ceil(Math.max(-rect.top, rect.bottom - height)),
      selector: el.id ? '#' + CSS.escape(el.id) : el.localName + (el.classList.length ? '.' + CSS.escape(el.classList[0]) : '') });
  }
  return found;
}

export async function scanBreakpoints({ doc, frame, page }, changes, sample, range, pace, progress) {
  const collector = breakpointCollector(range);
  localizeCopy(doc, sample);
  syncChanges(doc, changes);
  const placed = placedByScripts(doc, page.follows || []);
  frame.style.height = range.visibleHeight + 'px';
  let last = performance.now();
  for (let w = range.start; w <= range.end; w++) {
    await pace();
    frame.style.width = w + 'px';
    // Flush the host frame layout before reading the viewport and its media queries.
    frame.getBoundingClientRect();
    const win = doc.defaultView;
    const { found } = scanPage(win, { isTouch: range.touch }, asideOf(win));
    collector.record(w, [...found, ...pinnedControls(doc, range.visibleHeight)].filter((item) => !placed.has(item.id)));
    if (performance.now() - last > 90) { progress(w - range.start + 1); last = performance.now(); }
  }
  return collector.results();
}
