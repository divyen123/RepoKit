import { useCallback, useEffect, useMemo, useState } from 'react';
import { syncChanges } from '../page/changes.js';
import { byId } from '../page/frame.js';
import { explainPart, findCauses } from '../page/why/index.js';
import { explainProperty, letWin, readRules } from '../page/why/rules.js';
import { createPacer, sizeHiddenFrame, useHiddenFrame } from './useHiddenFrame.js';

/** Looks for layout rules that fail: { causes, part, isBusy, fightFor }. `picked` is the part that a person asks about. */
export function useCauses({ page, changes, width, picked, isOn, rendering }) {
  const hidden = useHiddenFrame(page, isOn), [found, setFound] = useState(null), [part, setPart] = useState(null);
  const run = useCallback((work) => {
    const stop = new AbortController(), { doc, frame } = hidden, pace = createPacer(stop.signal, doc);
    const timer = setTimeout(async () => {
      try {
        await pace();
        sizeHiddenFrame(frame, width, rendering?.height);
        syncChanges(doc, changes);
        await work(doc, { width, pace, setWidth: (size) => sizeHiddenFrame(frame, size) });
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    }, 60);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [hidden, changes, width, rendering]);

  // One after the other, because both change the hidden page for a moment.
  const isFresh = found?.run === run;
  useEffect(() => (hidden ? run(async (doc, place) => { const causes = await findCauses(doc, place); setFound({ page, run, causes }); }) : undefined), [hidden, page, run]);
  useEffect(() => (hidden && isFresh && picked ? run(async (doc, place) => { const result = await explainPart(doc, picked, place); setPart({ run, id: picked, ...result }); }) : undefined), [hidden, isFresh, picked, run]);

  /** The rules that want to set a property of the picked part, and what would let each of them win. */
  const fightFor = useCallback((prop) => {
    const el = hidden && byId(hidden.doc, picked);
    if (!el) return [];
    sizeHiddenFrame(hidden.frame, width);
    const known = readRules(hidden.doc), list = explainProperty(el, prop, known);
    return list.map((item) => (item.isWinner ? item : { ...item, fix: letWin(el, prop, item, list[0], known.order) }));
  }, [hidden, picked, width]);
  return useMemo(() => ({ causes: found?.page === page ? found.causes : null, part: part?.id === picked && part.run === run ? part : null, isBusy: !isFresh, fightFor }), [found, page, part, picked, run, isFresh, fightFor]);
}
