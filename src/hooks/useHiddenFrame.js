import { useEffect, useState } from 'react';
import { frameHtml, prepare } from '../page/frame.js';

export function sizeHiddenFrame(frame, width, height) {
  frame.style.width = `${width}px`;
  if (height) frame.style.height = `${height}px`;
}

/** A second copy of a page, far outside the window. It is measured at many sizes while the visible one stays still. */
export function useHiddenFrame(page, isOn) {
  const [ready, setReady] = useState(null);
  useEffect(() => {
    if (!isOn) return undefined;
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = `position:fixed;top:0;left:-30000px;width:${page.width}px;height:${page.height}px;border:0;visibility:hidden;pointer-events:none`;
    frame.onload = async () => {
      const doc = frame.contentDocument;
      if (!doc?.body) return;
      prepare(doc);
      await Promise.race([doc.fonts.ready, new Promise((resolve) => { setTimeout(resolve, 3000); })]);
      if (frame.isConnected) setReady({ page, frame, doc });
    };
    frame.srcdoc = frameHtml(page.html, page.source === 'folder');
    document.body.append(frame);
    return () => { frame.remove(); setReady(null); };
  }, [page, isOn]);
  return ready?.page === page ? ready : null;
}

/** Gives the browser a moment to draw and to react. Rejects once the work is no longer wanted, or its frame is gone. */
export function createPacer(signal, doc, slice = 14) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since > slice) { await new Promise((resolve) => { setTimeout(resolve); }); since = performance.now(); }
    if (signal.aborted || !doc.defaultView) throw new DOMException('No longer needed', 'AbortError');
  };
}
