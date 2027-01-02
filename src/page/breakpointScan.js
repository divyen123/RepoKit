import { breakpointCollector } from '../core/page/breakpoints.js';
import { asideOf } from './aside.js';
import { syncChanges } from './changes.js';
import { localizeCopy } from './localization.js';
import { placedByScripts } from './measure.js';
import { scanPage } from './overflow.js';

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
    collector.record(w, found.filter((item) => !placed.has(item.id)));
    if (performance.now() - last > 90) { progress(w - range.start + 1); last = performance.now(); }
  }
  return collector.results();
}
