import { TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { make } from '../../page/draw.js';
import { frameHtml } from '../../page/frame.js';
import { emptyFrom, hostOf } from '../../page/parts.js';

const GHOST_CSS = 'html,body,[data-rk-host]{min-height:0!important;max-width:none!important;margin:0!important;padding:0!important;overflow:hidden!important}';
const WIDEST = 280, HIGHEST = 170;

/**
 * The part that is being dragged, as it looks on the page, with the place where it would land. `ref` belongs to usePartDrag(), which moves it.
 * The frame is there all the time, so that a drag never has to wait for it. `onLeast` hears how narrow the part can get.
 */
export default function Ghost({ ref, page, ground, drag, scale, width, onLeast }) {
  const frame = useRef(null), [size, setSize] = useState(null), item = drag?.item, slot = drag?.slot;
  const source = useMemo(() => { const { before, after } = emptyFrom(page.html, GHOST_CSS); return frameHtml(before + after, page.source === 'folder'); }, [page]);
  useLayoutEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!item || !doc?.body) return;
    const holder = doc.createElement('div'), measure = (wide) => { holder.style.width = wide; return holder.getBoundingClientRect(); };
    Object.assign(holder.style, { display: 'flow-root', maxWidth: `${width}px` });
    for (const [name, value] of Object.entries(ground)) if (name !== 'min-height') holder.style.setProperty(name, value);
    holder.append(make(doc, item.node));
    hostOf(doc).replaceChildren(holder);
    onLeast(measure('min-content').width);
    // A title on the page is as wide as the page, but its words are not.
    const wide = item.width || (item.node.box || item.kind ? width : Infinity), box = measure(`${Math.min(wide, item.move || wide === Infinity ? Math.ceil(measure('max-content').width) : wide)}px`);
    setSize({ item, width: Math.max(8, box.width), height: Math.max(4, box.height) });
  }, [item, width, ground, onLeast]);
  const isShown = size && size.item === item, small = isShown ? Math.min(Math.max(scale, 0.35), WIDEST / size.width, 1) : 1, high = isShown ? Math.min(size.height * small, HIGHEST) : 0;
  return (
    <div ref={ref} className="rk-ghost" data-on={Boolean(drag) || undefined} data-off={!slot || undefined} data-warn={Boolean(slot?.warning) || undefined} aria-hidden="true">
      <p>{slot?.warning && <TriangleAlert />}{slot ? slot.warning || slot.words : 'Let go here to leave it as it was'}</p>
      <div style={{ width: isShown ? size.width * small : 0, height: high }}><iframe ref={frame} title="The part you are dragging" tabIndex={-1} sandbox="allow-same-origin" srcDoc={source} style={{ width: isShown ? size.width : 300, height: isShown ? size.height : 100, transform: `scale(${small})` }} /></div>
    </div>
  );
}
