import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { syncChanges } from '../../page/changes.js';
import { byId, frameHtml, idOf, nameOf, prepare, scrollerOf } from '../../page/frame.js';
import Ruler from './Ruler.jsx';

const NEXT = { ArrowUp: (el) => (el.localName === 'body' ? null : el.parentElement), ArrowDown: (el) => el.firstElementChild, ArrowLeft: (el) => el.previousElementSibling, ArrowRight: (el) => el.nextElementSibling };

/** One line with ends that shows a size, as on a technical drawing. */
function Dimension({ kind, value, size }) {
  return <span className="rk-dim" data-kind={kind} style={size ? { '--size': `${size}px` } : undefined}>{value !== undefined && <b>{value}</b>}</span>;
}

/**
 * A page on the drawing table. `marks` are [{ id, tone, kind, value, size, note }]. The page itself can't be used:
 * a sheet of glass lies on it, which passes on scrolling and says what was clicked. `api` turns a place in the window into
 * one on the page, `onGrab` says that a part was pressed, `onKey` gets keys first and returns true when it used one.
 * `isQuiet` hides the name of what is under the pointer.
 */
export default function PageFrame({ page, changes, width, onWidth, height, marks = [], stretches, after, onReady, onPick, onGrab, onKey, api, isQuiet, label = 'The page', children, className = '' }) {
  const stage = useRef(null), frame = useRef(null), drag = useRef(null), [doc, setDoc] = useState(null), [room, setRoom] = useState(null), [boxes, setBoxes] = useState([]), [hover, setHover] = useState(null);
  const html = useMemo(() => frameHtml(page.html), [page.html]);
  const scale = room ? Math.min(1, room.width / width) : 1, frameHeight = height || (room ? Math.max(420, Math.round(room.height / scale)) : 800);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  function load() {
    const next = frame.current.contentDocument;
    if (!next?.body) return;
    prepare(next);
    setHover(null);
    setDoc(next);
  }

  // Changes first, then what the module does with the page, then the news that it can be measured.
  useEffect(() => {
    if (!doc) return undefined;
    syncChanges(doc, changes);
    const undo = after?.(doc);
    onReady?.(doc);
    return undo;
  }, [doc, changes, after, onReady]);

  const measure = useCallback(() => {
    if (!doc?.defaultView) return;
    const wanted = hover === null || isQuiet || marks.some(({ id, tone }) => id === hover && tone === 'pick') ? marks : [...marks, { id: hover, tone: 'hover', note: nameOf(byId(doc, hover) || doc.body) }];
    setBoxes(wanted.flatMap((mark) => {
      const box = byId(doc, mark.id)?.getBoundingClientRect();
      return box ? [{ ...mark, left: box.left * scale, top: box.top * scale, width: box.width * scale, height: box.height * scale }] : [];
    }));
  }, [doc, marks, hover, isQuiet, scale]);
  useLayoutEffect(() => {
    if (!doc) return undefined;
    let next = 0;
    const soon = () => { cancelAnimationFrame(next); next = requestAnimationFrame(measure); };
    soon();
    doc.addEventListener('scroll', soon, true);
    const observer = new ResizeObserver(soon);
    observer.observe(doc.documentElement);
    return () => { cancelAnimationFrame(next); doc.removeEventListener('scroll', soon, true); observer.disconnect(); };
  }, [doc, measure, changes, width, frameHeight, after]);

  useImperativeHandle(api, () => ({ toPage: (x, y) => { const box = frame.current.getBoundingClientRect(); return { x: (x - box.left) / scale, y: (y - box.top) / scale, isInside: x >= box.left && x <= box.right && y >= box.top && y <= box.bottom }; } }), [scale]);

  const under = (event) => { const box = event.currentTarget.getBoundingClientRect(); return doc?.elementFromPoint((event.clientX - box.left) / scale, (event.clientY - box.top) / scale); };
  const scroll = (el, x, y) => { if (!el) return; if (y) scrollerOf(el, 'Y').scrollTop += y; if (x) scrollerOf(el, 'X').scrollLeft += x; };
  function key(event) {
    const picked = byId(doc, marks.find(({ tone }) => tone === 'pick')?.id);
    if (onKey?.(event)) return;
    if (event.key === 'Escape' && picked) { onPick?.(null); return; }
    if (!NEXT[event.key]) return;
    event.preventDefault();
    const next = picked ? NEXT[event.key](picked) : doc?.body;
    if (next) { onPick?.(idOf(next)); next.scrollIntoView({ block: 'nearest' }); }
  }

  return (
    <div className={`rk-table ${className}`}>
      <Ruler width={width} scale={scale} stretches={stretches} onWidth={onWidth} />
      <div ref={stage} className="rk-table-room">
        <div className="rk-sheet" style={{ width: width * scale, height: height ? height * scale : undefined }}>
          <iframe ref={frame} key={page.key} title={`${page.title}, a copy`} srcDoc={html} sandbox="allow-same-origin" tabIndex={-1} onLoad={load} style={{ width, height: frameHeight, transform: `scale(${scale})` }} />
          <div className="rk-glass-sheet" role="application" tabIndex={0} aria-label={`${label}. Use the arrow keys to move between its parts: up to what is around, down to what is inside.`}
            onKeyDown={key} onPointerLeave={() => setHover(null)} onWheel={(event) => scroll(under(event), event.deltaX / scale, event.deltaY / scale)}
            onPointerDown={(event) => { drag.current = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY, moved: 0, el: under(event) }; if (event.pointerType === 'mouse' && event.button === 0) onGrab?.(under(event), event); }}
            onPointerMove={(event) => {
              const from = drag.current;
              if (event.pointerType === 'mouse') { const id = idOf(under(event)); if (id !== hover) setHover(id); } else if (from) { scroll(from.el, (from.x - event.clientX) / scale, (from.y - event.clientY) / scale); from.moved += Math.abs(from.x - event.clientX) + Math.abs(from.y - event.clientY); from.x = event.clientX; from.y = event.clientY; }
            }}
            onPointerUp={(event) => { const moved = drag.current?.moved > 6; drag.current = null; if (!moved) onPick?.(idOf(under(event))); }} />
          <div className="rk-marks" aria-hidden="true">
            {boxes.map((box, i) => <i key={`${box.id} ${box.tone} ${i}`} data-tone={box.tone} data-low={box.top < 24 || undefined} style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>{box.kind && <Dimension kind={box.kind} value={box.value} size={box.size ? box.size * scale : 0} />}{box.note && <em>{box.note}</em>}</i>)}
          </div>
          {typeof children === 'function' ? doc && children({ doc, scale, boxes }) : children}
        </div>
      </div>
    </div>
  );
}
