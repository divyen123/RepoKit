import EditorSurface from '../frontend/EditorSurface.jsx';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useScreenCopy } from '../../hooks/useScreenCopy.js';
import { syncChanges } from '../../page/changes.js';
import { byId, frameHtml, idOf, prepare, scrollerOf, scrollShare } from '../../page/frame.js';
import { localizeCopy } from '../../page/localization.js';
import { watchRendering } from '../../page/rendering.js';

const KEYS = { ArrowDown: 60, ArrowUp: -60, PageDown: 0.85, PageUp: -0.85, Home: -1e6, End: 1e6 };

/** The page on one screen. Scrolling and clicking are told to the others. `marks` are [{ id, text, tone }]. An `isAway` screen can't be seen, but is still measured. */
export default function DeviceFrame({ screen, editor, page, sample, changes, scale, marks, isBig, isAway, onBig, onReady, onScroll, onPick }) {
  const { view, isTurning } = useScreenCopy(page, screen.width), frame = useRef(null), [doc, setDoc] = useState(null), [boxes, setBoxes] = useState([]), [thumb, setThumb] = useState(null), html = useMemo(() => frameHtml(view.html, view.source === 'folder'), [view.html, view.source]);
  const load = () => { const next = frame.current.contentDocument; if (!next?.body) return; prepare(next); localizeCopy(next, sample); setDoc(next); };
  useEffect(() => {
    if (!doc?.defaultView || isTurning) return undefined;
    syncChanges(doc, changes);
    const ready = () => onReady(screen.id, doc, changes);
    ready();
    // Temporary style changes during fix trials must not start a fresh scan.
    return watchRendering(doc, ready, false, false);
  }, [doc, changes, screen.id, isTurning, onReady]);
  const measure = useCallback(() => { if (!doc?.defaultView) return; setThumb(doc.defaultView.innerWidth === doc.documentElement.clientWidth && scrollShare(doc.scrollingElement)); setBoxes(marks.flatMap((mark) => { const box = byId(doc, mark.id)?.getBoundingClientRect(); return box?.width ? [{ ...mark, left: Math.max(0, box.left) * scale, top: box.top * scale, width: (Math.min(box.right, screen.width) - Math.max(0, box.left)) * scale, height: box.height * scale }] : []; })); }, [doc, marks, scale, screen.width]);
  useLayoutEffect(() => {
    if (!doc) return undefined;
    let next = requestAnimationFrame(measure);
    const soon = () => { cancelAnimationFrame(next); next = requestAnimationFrame(measure); };
    doc.addEventListener('scroll', soon, true);
    return () => { cancelAnimationFrame(next); doc.removeEventListener('scroll', soon, true); };
  }, [doc, measure, changes]);
  const under = (event) => { const box = event.currentTarget.getBoundingClientRect(); return doc?.elementFromPoint((event.clientX - box.left) / scale, (event.clientY - box.top) / scale); };
  function scroll(el, by) { if (!el || !by) return; scrollerOf(el, 'Y').scrollTop += by; onScroll(screen.id, el); }
  return (
    <figure className="rk-scan-screen" data-away={isAway || undefined} inert={isAway} style={{ width: isAway ? 0 : screen.width * scale }}>
      <figcaption><b>{screen.label}</b> <span>{screen.width}</span><button type="button" className="rk-ws-icon-btn" aria-label={isBig ? 'Show all screens' : `Make ${screen.label} bigger`} title={isBig ? 'Show all screens' : 'Make bigger'} onClick={onBig}>{isBig ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}</button></figcaption>
      <div className="rk-scan-glass" style={{ height: screen.height * scale }}>
        <iframe ref={frame} key={view.key} title={`${page.title} on ${screen.label}`} srcDoc={html} sandbox="allow-same-origin" tabIndex={-1} onLoad={load} style={{ width: screen.width, height: screen.height, transform: `scale(${scale})` }} />
        <div className="rk-marks" aria-hidden="true">{boxes.map((box, i) => <i key={`${box.id} ${i}`} data-tone={box.tone} data-low={box.top < 16 || undefined} style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>{box.text && <em>{box.text}</em>}</i>)}</div>
        <div className="rk-glass-sheet" role="application" tabIndex={0} aria-label={`${screen.label}. Arrow keys scroll all screens.`}
          onKeyDown={(event) => { const by = KEYS[event.key]; if (by && doc) { event.preventDefault(); scroll(doc.elementFromPoint(screen.width / 2, screen.height / 2) || doc.body, Math.abs(by) < 1 ? by * screen.height : by); } }}
          onWheel={(event) => scroll(under(event), event.deltaY / scale)} onClick={(event) => onPick(idOf(under(event)), doc)} />
        {editor && doc && !isAway && <EditorSurface editor={editor} doc={doc} scale={scale} />}
        {thumb && <i className="rk-thumb" aria-hidden="true" style={thumb} />}
        {isTurning && <p className="rk-desk-note" role="status">Opening it here…</p>}
      </div>
    </figure>
  );
}
