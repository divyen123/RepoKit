import { useRef, useState } from 'react';
import { byId } from '../../page/frame.js';
import { snapSize } from '../../page/slots.js';

/** Three grips on the picked part that change its size. A size close to a neighbour's becomes the same. */
export default function Handles({ doc, tree, box, sheet, scale, onSize }) {
  const start = useRef(null), [shown, setShown] = useState(null);
  const down = (event, sides) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); const zoom = byId(doc, box.id)?.currentCSSZoom || 1; start.current = { x: event.clientX, y: event.clientY, width: box.width / scale, height: box.height / scale, zoom, sides, gesture: `size ${Date.now()}` }; };
  const move = (event) => {
    const from = start.current;
    if (!from) return;
    const styles = {}, news = [];
    for (const side of from.sides) { const by = side === 'width' ? event.clientX - from.x : event.clientY - from.y, { size, isSame } = snapSize(doc, tree, box.id, side, from[side] + by / scale); styles[side] = `${Math.round((size / from.zoom) * 10) / 10}px`; news.push({ side, size, isSame }); }
    setShown(news);
    onSize(styles, from.gesture);
  };
  const up = () => { start.current = null; setShown(null); };
  // A part as wide as the page keeps its grips inside, where they can be reached.
  const right = Math.min(box.left + box.width, sheet.width - 7), bottom = box.top + box.height;
  const grips = [['right', ['width'], { left: right, top: box.top + box.height / 2 }], ['bottom', ['height'], { left: box.left + box.width / 2, top: bottom }], ['corner', ['width', 'height'], { left: right, top: bottom }]]
    // On a small part they would lie on each other, so it only has the one at the corner.
    .filter(([id]) => id === 'corner' || (id === 'right' ? box.height >= 34 : box.width >= 44));
  return (
    <>
      {grips.map(([id, sides, place]) => <span key={id} className="rk-grip" data-side={id} style={place} onPointerDown={(event) => down(event, sides)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />)}
      {shown && <span className="rk-grip-size" data-same={shown.some(({ isSame }) => isSame) || undefined} style={{ left: Math.min(right + 10, sheet.width - 90), top: bottom + 8 }}>{shown.map(({ size }) => size).join(' × ')}{shown.some(({ isSame }) => isSame) && ', same as its neighbour'}</span>}
    </>
  );
}
