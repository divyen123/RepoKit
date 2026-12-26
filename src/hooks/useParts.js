import { useEffect, useState } from 'react';
import { collectParts } from '../page/parts.js';
import { createPacer, useHiddenFrame } from './useHiddenFrame.js';

/** The parts of a page for the shelf of Page Builder, or null while they are being looked for. */
export function useParts(page, isOn) {
  const [found, setFound] = useState(null), isDone = found?.page === page, hidden = useHiddenFrame(page, isOn && !isDone);
  useEffect(() => {
    if (!hidden) return undefined;
    const stop = new AbortController();
    collectParts(hidden.doc, createPacer(stop.signal, hidden.doc)).then((result) => setFound({ page, ...result }), (error) => { if (error.name !== 'AbortError') throw error; });
    return () => stop.abort();
  }, [hidden, page]);
  return isDone ? found : null;
}
