import { useEffect, useState } from 'react';
import { scanWidths } from '../core/page/widths.js';
import { syncChanges } from '../page/changes.js';
import { boxGroups, breaksNow, colorUses, roomFor, shortTexts } from '../page/measure.js';
import { createPacer, useHiddenFrame } from './useHiddenFrame.js';

const setWidth = (frame, width) => { frame.style.width = `${width}px`; };
const WAIT = 180, MOST_TEXTS = 500;

/**
 * Measures the page after every change: { now, scan, isBusy }. `now` belongs to the chosen width,
 * `scan` tells for many widths what breaks there.
 */
export function usePageCheck({ page, changes, width, isOn }) {
  const hidden = useHiddenFrame(page, isOn), [now, setNow] = useState(null), [scan, setScan] = useState(null);
  const isFresh = now?.page === page && now.changes === changes && now.width === width;

  useEffect(() => {
    if (!hidden) return undefined;
    const { doc, frame } = hidden, stop = new AbortController(), pace = createPacer(stop.signal, doc);
    const timer = setTimeout(async () => {
      try {
        await pace();
        setWidth(frame, width);
        syncChanges(doc, changes);
        const groups = boxGroups(doc), colors = colorUses(doc), breaks = breaksNow(doc), texts = [];
        for (const el of shortTexts(doc).slice(0, MOST_TEXTS)) { await pace(); setWidth(frame, width); texts.push(roomFor(el)); }
        setNow({ page, changes, width, measured: { groups, colors, breaks, texts } });
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    }, WAIT);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [hidden, page, changes, width]);

  // The other widths come after the chosen one, which people are waiting for.
  const canScan = Boolean(hidden) && now?.page === page && now.changes === changes;
  useEffect(() => {
    if (!canScan) return undefined;
    const { doc, frame } = hidden, stop = new AbortController(), pace = createPacer(stop.signal, doc);
    (async () => {
      const list = [];
      try {
        for (const size of scanWidths()) { await pace(); setWidth(frame, size); list.push({ width: size, breaks: breaksNow(doc) }); }
        setScan({ page, list });
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    })();
    return () => stop.abort();
  }, [canScan, hidden, page, changes]);

  return { now: now?.page === page ? now : null, scan: scan?.page === page ? scan.list : null, isBusy: !isFresh };
}
