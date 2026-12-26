import { useRef } from 'react';
import { clampWidth, NARROWEST, WIDEST } from '../../core/page/widths.js';

/** The ruler above the page. Its end is the edge of the screen: drag it to make the screen narrower or wider. */
export default function Ruler({ width, scale, stretches = [], onWidth }) {
  const start = useRef(null), longest = Math.max(width, ...stretches.map(({ to }) => to)), ticks = Array.from({ length: Math.floor(longest / 100) + 1 }, (_, i) => i * 100);
  const move = (event) => { if (start.current) onWidth(clampWidth(start.current.width + ((event.clientX - start.current.x) * 2) / start.current.scale)); };
  const key = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -50, PageUp: 50 }[event.key];
    if (step) { event.preventDefault(); onWidth(clampWidth(width + step * (event.shiftKey ? 10 : 1))); }
  };
  return (
    <div className="rk-ruler" style={{ width: width * scale }}>
      <svg width={longest * scale} height="22" aria-hidden="true">
        {ticks.map((x) => <g key={x}><line x1={x * scale + 0.5} x2={x * scale + 0.5} y1={x % 200 ? 15 : 10} y2="22" />{x % 200 === 0 && x > 0 && <text x={x * scale - 4} y="13">{x}</text>}</g>)}
      </svg>
      {stretches.map(({ from, to, count }) => <button key={from} type="button" className="rk-ruler-break" style={{ left: from * scale, width: Math.max(4, (to - from) * scale) }} title={`${count === 1 ? 'Something breaks' : `${count} parts break`} on screens from ${from} to ${to}px. Click to see it.`} aria-label={`Show the page at ${from}px, where ${count === 1 ? 'something breaks' : `${count} parts break`}`} onClick={() => onWidth(Math.round((from + to) / 2))} />)}
      <div className="rk-ruler-end" role="slider" tabIndex={0} aria-label="Screen width" aria-valuemin={NARROWEST} aria-valuemax={WIDEST} aria-valuenow={width} aria-valuetext={`${width} pixels`} onKeyDown={key}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); start.current = { x: event.clientX, width, scale }; }} onPointerMove={move} onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }}>
        <b>{width}</b>
      </div>
    </div>
  );
}
