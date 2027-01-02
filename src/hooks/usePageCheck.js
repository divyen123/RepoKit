import { useEffect, useState } from 'react';
import { scanWidths } from '../core/page/widths.js';
import { syncChanges } from '../page/changes.js';
import { boxGroups, breaksNow, colorUses, placedByScripts, roomFor, shortTexts } from '../page/measure.js';
import { createPacer, sizeHiddenFrame, useHiddenFrame } from './useHiddenFrame.js';

const WAIT = 180, MOST_TEXTS = 500;
/** What breaks at this width, without the parts that scripts would put somewhere else on such a screen. */
function reliable(doc, page, width) {
  const breaks = breaksNow(doc);
  if (!page.follows?.length || width === page.width) return breaks;
  const placed = placedByScripts(doc, page.follows);
  return breaks.filter(({ id, other }) => !placed.has(id) && !placed.has(other));
}

/**
 * Measures the page after every change: { now, scan, isBusy }. `now` belongs to the chosen width and to `page`, which is the page as it is
 * on such a screen. `scan` tells for many widths what breaks there, and goes by the page as it was opened.
 */
export function usePageCheck({ page, opened = page, changes, width, isOn, rendering }) {
  const hidden = useHiddenFrame(page, isOn), other = useHiddenFrame(opened, isOn && opened !== page), wide = opened === page ? hidden : other, [now, setNow] = useState(null), [scan, setScan] = useState(null);
  const isFresh = now?.page === page && now.changes === changes && now.width === width && now.rendering === rendering;

  useEffect(() => {
    if (!hidden) return undefined;
    const { doc, frame } = hidden, stop = new AbortController(), pace = createPacer(stop.signal, doc);
    const timer = setTimeout(async () => {
      try {
        await pace();
        sizeHiddenFrame(frame, width, rendering?.height);
        syncChanges(doc, changes);
        const groups = boxGroups(doc), colors = colorUses(doc), breaks = reliable(doc, page, width), texts = [];
        for (const el of shortTexts(doc).slice(0, MOST_TEXTS)) { await pace(); texts.push(roomFor(el)); }
        setNow({ page, changes, width, rendering, measured: { groups, colors, breaks, texts } });
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    }, WAIT);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [hidden, page, changes, width, rendering]);

  // The other widths come after the chosen one, which people are waiting for.
  const canScan = Boolean(wide) && isFresh;
  useEffect(() => {
    if (!canScan) return undefined;
    const { doc, frame } = wide, stop = new AbortController(), pace = createPacer(stop.signal, doc);
    (async () => {
      const list = [];
      try {
        await pace();
        syncChanges(doc, changes);
        for (const size of scanWidths()) { await pace(); sizeHiddenFrame(frame, size, rendering?.height); list.push({ width: size, breaks: reliable(doc, opened, size) }); }
        setScan({ page: opened, list });
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    })();
    return () => stop.abort();
  }, [canScan, wide, opened, changes, rendering]);

  return { now: now?.page === page ? now : null, scan: scan?.page === opened ? scan.list : null, isBusy: !isFresh };
}
