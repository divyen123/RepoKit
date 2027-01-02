import EditorSurface from './EditorSurface.jsx';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePreviewSize } from '../../hooks/usePreviewSize.js';
import { syncChanges } from '../../page/changes.js';
import { byId, frameHtml, idOf, nameOf, prepare, reveal, scrollBy, scrollShare } from '../../page/frame.js';
import Ruler from './Ruler.jsx';

const NEXT = { ArrowUp: (el) => (el.localName === 'body' ? null : el.parentElement), ArrowDown: (el) => el.firstElementChild, ArrowLeft: (el) => el.previousElementSibling, ArrowRight: (el) => el.nextElementSibling };
/** How far these keys scroll, for a window of this height. */
const SCROLL = { PageDown: (height) => height * 0.9, PageUp: (height) => height * -0.9, ' ': (height) => height * 0.9, Home: () => -1e9, End: () => 1e9 };

/** One line with ends that shows a size, as on a technical drawing. */
function Dimension({ kind, value, size }) {
  return <span className="rk-dim" data-kind={kind} style={size ? { '--size': `${size}px` } : undefined}>{value !== undefined && <b>{value}</b>}</span>;
}

/**
 * A page on the drawing table. `marks` are [{ id, tone, kind, value, size, note }]. The page itself can't be used:
 * a sheet of glass lies on it, which passes on scrolling and says what was clicked. `aim(el)` gives the part that a click on an element
 * means, `onGrab` hears that something was pressed, and `onEdit` that it was clicked twice. `api` turns a place in the window into one on
 * the page and scrolls it. `isQuiet` hides the name of what is under the pointer, `isOpen` takes the glass away, and `note` says something
 * at the bottom, such as what is still being done.
 */
export default function PageFrame({ page, editor, changes, width, onWidth, height, marks = [], stretches, after, onReady, aim = idOf, onPick, onGrab, onEdit, api, isQuiet, isOpen, note, label = 'The page', children, className = '' }) {
  const stage = useRef(null), frame = useRef(null), glass = useRef(null), drag = useRef(null), [doc, setDoc] = useState(null), room = usePreviewSize(stage), [boxes, setBoxes] = useState([]), [bar, setBar] = useState(0), [thumb, setThumb] = useState(null), [hover, setHover] = useState(null);
  const html = useMemo(() => frameHtml(page.html, page.source === 'folder'), [page.html, page.source]);
  // What scripts have placed belongs to a window as high as the one it was placed in. Such a page is shown whole.
  const own = height || (page.follows?.length ? page.height : 0), scale = room ? Math.min(1, room.width / width, own && !height ? room.height / own : 1) : 1, frameHeight = own || (room ? Math.max(420, Math.round(room.height / scale)) : 800);

  function load() {
    const next = frame.current.contentDocument;
    if (!next?.body) return;
    prepare(next);
    setHover(null);
    setDoc(next);
  }

  // Changes first, then what the module does with the page, then the news that it can be measured. A page that is being replaced has no window.
  useEffect(() => {
    if (!doc?.defaultView) return undefined;
    syncChanges(doc, changes);
    const undo = after?.(doc);
    onReady?.(doc);
    return undo;
  }, [doc, changes, after, onReady]);

  const measure = useCallback(() => {
    if (!doc?.defaultView) return;
    const root = doc.scrollingElement, wide = Math.max(0, doc.defaultView.innerWidth - doc.documentElement.clientWidth);
    setBar(wide);
    setThumb(!wide && scrollShare(root));
    const picked = marks.find(({ tone }) => tone === 'pick')?.id, el = byId(doc, hover), wanted = hover === null || isQuiet || hover === picked ? marks : [...marks, { id: hover, tone: 'hover', note: nameOf(el || doc.body), isAround: Boolean(picked && el?.contains(byId(doc, picked))) }];
    setBoxes(wanted.flatMap((mark) => {
      const box = byId(doc, mark.id)?.getBoundingClientRect();
      return box ? [{ ...mark, left: box.left * scale, top: box.top * scale, width: box.width * scale, height: box.height * scale }] : [];
    }));
  }, [doc, marks, hover, isQuiet, scale]);
  useLayoutEffect(() => {
    if (!doc?.defaultView) return undefined;
    let next = 0;
    const soon = () => { cancelAnimationFrame(next); next = requestAnimationFrame(measure); };
    soon();
    doc.addEventListener('scroll', soon, true);
    // Keep resize notifications in the same document as the measured element, including during teardown.
    const observer = new doc.defaultView.ResizeObserver(soon);
    observer.observe(doc.documentElement);
    return () => { cancelAnimationFrame(next); doc.removeEventListener('scroll', soon, true); observer.disconnect(); };
  }, [doc, measure, changes, width, frameHeight, after]);

  useImperativeHandle(api, () => ({
    /** The nearest place on the page. `isNear` is false for places that have nothing to do with it. */
    toPage(x, y) {
      const box = frame.current.getBoundingClientRect(), desk = stage.current.getBoundingClientRect(), within = (value, size) => Math.min(Math.max(value, 1), size - 1);
      return { x: within((x - box.left) / scale, width), y: within((y - box.top) / scale, frameHeight), top: y - box.top, bottom: box.bottom - y, reach: 1 / scale, isNear: x >= desk.left - 20 && x <= desk.right + 20 && y >= desk.top - 40 && y <= desk.bottom + 20 };
    },
    scroll: (by) => { const from = doc?.scrollingElement.scrollTop; scrollBy(doc?.body, 0, by / scale); return doc?.scrollingElement.scrollTop !== from; },
    focus: () => glass.current.focus({ preventScroll: true }),
  }), [doc, scale, width, frameHeight]);

  const under = (event) => { const box = event.currentTarget.getBoundingClientRect(); return doc?.elementFromPoint((event.clientX - box.left) / scale, (event.clientY - box.top) / scale); };
  function key(event) {
    const picked = byId(doc, marks.find(({ tone }) => tone === 'pick')?.id);
    if (event.key === 'Escape' && picked) { onPick?.(null); return; }
    if (event.key === 'Enter' && picked) onEdit?.(idOf(picked));
    if (SCROLL[event.key] && doc) { event.preventDefault(); scrollBy(picked || doc.body, 0, SCROLL[event.key](doc.defaultView.innerHeight) * (event.shiftKey ? -1 : 1)); return; }
    if (!NEXT[event.key]) return;
    event.preventDefault();
    const next = picked ? NEXT[event.key](picked) : doc?.body;
    if (next) { onPick?.(idOf(next)); reveal(next, false); }
  }

  return (
    <div className={`rk-desk ${className}`}>
      <Ruler width={width} scale={scale} stretches={stretches} onWidth={onWidth} />
      <div ref={stage} className="rk-desk-room">
        <div className="rk-desk-sheet" style={{ width: width * scale, height: own ? own * scale : undefined }}>
          <iframe ref={frame} key={page.key} title={`${page.title}, a copy`} srcDoc={html} sandbox="allow-same-origin" tabIndex={-1} onLoad={load} style={{ width, height: frameHeight, transform: `scale(${scale})` }} />
          <div ref={glass} className="rk-glass-sheet" role="application" tabIndex={0} style={{ right: bar * scale, pointerEvents: isOpen ? 'none' : undefined }} aria-label={`${label}. Use the arrow keys to move between its parts: up to what is around, down to what is inside.`}
            onKeyDown={key} onPointerLeave={() => setHover(null)} onWheel={(event) => scrollBy(under(event), event.deltaX / scale, event.deltaY / scale)}
            onPointerDown={(event) => { drag.current = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY, moved: 0, el: under(event) }; if (event.pointerType === 'mouse' && event.button === 0) onGrab?.(under(event), event); }} onDoubleClick={(event) => onEdit?.(aim(under(event)))}
            onPointerMove={(event) => {
              const from = drag.current;
              if (event.pointerType === 'mouse') { const id = aim(under(event)); if (id !== hover) setHover(id); } else if (from) { scrollBy(from.el, (from.x - event.clientX) / scale, (from.y - event.clientY) / scale); from.moved += Math.abs(from.x - event.clientX) + Math.abs(from.y - event.clientY); from.x = event.clientX; from.y = event.clientY; }
            }}
            onPointerUp={(event) => {
              const moved = drag.current?.moved > 6; drag.current = null;
              if (moved || event.button) return;
              const id = aim(under(event));
              if (editor) editor.choose(doc, id); else onPick?.(id);
            }} />
          {editor && doc && <EditorSurface editor={editor} doc={doc} scale={scale} />}
          <div className="rk-marks" aria-hidden="true">
            {boxes.map((box, i) => <i key={`${box.id} ${box.tone} ${i}`} data-tone={box.tone} data-low={box.top < 24 || undefined} data-edge={box.left < 2 || undefined} data-around={box.isAround || undefined} style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>{box.kind && <Dimension kind={box.kind} value={box.value} size={box.size ? box.size * scale : 0} />}{box.note && <em>{box.note}</em>}</i>)}
          </div>
          {thumb && <i className="rk-thumb" aria-hidden="true" style={thumb} />}
          {typeof children === 'function' ? doc && children({ doc, scale, boxes, height: frameHeight * scale }) : children}
          {note && <p className="rk-desk-note" role="status">{note}</p>}
        </div>
      </div>
    </div>
  );
}
