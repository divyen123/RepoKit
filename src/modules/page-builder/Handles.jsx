import { useRef, useState } from 'react';
import { snapSize } from '../../page/slots.js';

/** Three grips on the picked part that change its size. A size close to a neighbour's becomes the same. */
export default function Handles({ doc, tree, box, scale, onSize }) {
  const start = useRef(null), [shown, setShown] = useState(null);
  const down = (event, sides) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); start.current = { x: event.clientX, y: event.clientY, width: box.width / scale, height: box.height / scale, sides, gesture: `size ${Date.now()}` }; };
  const move = (event) => {
    const from = start.current;
    if (!from) return;
    const styles = {}, news = [];
    for (const side of from.sides) { const by = side === 'width' ? event.clientX - from.x : event.clientY - from.y, { size, isSame } = snapSize(doc, tree, box.id, side, from[side] + by / scale); styles[side] = `${size}px`; news.push({ side, size, isSame }); }
    setShown(news);
    onSize(styles, from.gesture);
  };
  const up = () => { start.current = null; setShown(null); };
  const grips = [['right', ['width'], { left: box.left + box.width, top: box.top + box.height / 2 }], ['bottom', ['height'], { left: box.left + box.width / 2, top: box.top + box.height }], ['corner', ['width', 'height'], { left: box.left + box.width, top: box.top + box.height }]];
  return (
    <>
      {grips.map(([id, sides, place]) => <span key={id} className="rk-grip" data-side={id} style={place} onPointerDown={(event) => down(event, sides)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />)}
      {shown && <span className="rk-grip-size" data-same={shown.some(({ isSame }) => isSame) || undefined} style={{ left: box.left + box.width + 10, top: box.top + box.height + 8 }}>{shown.map(({ size }) => size).join(' × ')}{shown.some(({ isSame }) => isSame) && ', same as its neighbour'}</span>}
    </>
  );
}
