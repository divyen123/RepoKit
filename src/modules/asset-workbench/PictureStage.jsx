import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LOOKS_SAME } from '../../core/assets/damage.js';

const LENS = 240, ZOOMS = [2, 4, 8];
const load = async (url) => { const image = new Image(); image.src = url; await image.decode(); return image; };

/**
 * A picture before and after, split by a line that can be moved. A lens over it shows both sides of the same place much
 * bigger. `damage` colours the places that changed most.
 */
export default function PictureStage({ before, after, width, height, damage, isDrawing, label }) {
  const room = useRef(null), lens = useRef(null), images = useRef(null), map = useRef(null), [size, setSize] = useState(null), [split, setSplit] = useState(50), [spot, setSpot] = useState(null), [zoom, setZoom] = useState(4), [isMap, setIsMap] = useState(false);
  useLayoutEffect(() => { const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height })); observer.observe(room.current); return () => observer.disconnect(); }, []);
  const scale = size ? Math.min(size.width / width, size.height / height, isDrawing ? 99 : 1.5) : 0, wide = width * scale, tall = height * scale;

  const drawLens = useCallback(() => {
    const canvas = lens.current;
    if (!canvas || !images.current || !spot) return;
    const ink = canvas.getContext('2d'), dense = canvas.width / LENS, times = zoom * dense * (isDrawing ? scale : 1), part = canvas.width / times, middle = canvas.width / 2;
    ink.setTransform(1, 0, 0, 1, 0, 0); ink.fillStyle = '#808080'; ink.fillRect(0, 0, canvas.width, canvas.height); ink.imageSmoothingEnabled = isDrawing;
    images.current.forEach((image, side) => { const ratio = image.naturalWidth / width; ink.save(); ink.beginPath(); ink.rect(side ? middle : 0, 0, middle, canvas.height); ink.clip(); ink.drawImage(image, (spot.x - part / 2) * ratio, (spot.y - part / 2) * ratio, part * ratio, part * ratio, 0, 0, canvas.width, canvas.height); ink.restore(); });
    ink.fillStyle = '#fff'; ink.fillRect(middle - dense, 0, dense * 2, canvas.height);
  }, [spot, zoom, scale, width, isDrawing]);
  useEffect(() => { let isOver = false; images.current = null; Promise.all([before, after || before].map(load)).then((list) => { if (!isOver) { images.current = list; drawLens(); } }, () => {}); return () => { isOver = true; }; }, [before, after]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(drawLens, [drawLens]);

  useEffect(() => {
    if (!isMap || !damage || !map.current) return;
    const canvas = map.current, ink = canvas.getContext('2d'), pixels = ink.createImageData(damage.columns, damage.rows);
    damage.scores.forEach((score, i) => { const loss = Math.max(0, 1 - score) / (1 - LOOKS_SAME), strength = loss < 1 ? loss ** 2 * 0.2 : Math.min(0.85, 0.35 + loss * 0.12); pixels.data.set([225, 29, 72, strength * 255], i * 4); });
    ink.putImageData(pixels, 0, 0);
  }, [isMap, damage]);

  const move = (event) => { const box = event.currentTarget.getBoundingClientRect(); setSpot({ x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale }); };
  const step = (event) => { const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]; if (!by) { if (event.key === 'Escape') setSpot(null); return; } event.preventDefault(); const far = (event.shiftKey ? 60 : 12) / scale, from = spot || { x: width / 2, y: height / 2 }; setSpot({ x: Math.min(width, Math.max(0, from.x + by[0] * far)), y: Math.min(height, Math.max(0, from.y + by[1] * far)) }); };
  const worst = damage && damage.worst.score < 1 ? damage.worst : null, ratio = damage ? width / (damage.width || width) : 1;
  const showWorst = () => { setSpot({ x: Math.min(width, (worst.x + worst.size / 2) * ratio), y: Math.min(height, (worst.y + worst.size / 2) * ratio) }); };
  const away = 26, left = spot && Math.min(Math.max(-8, spot.x * scale + (spot.x * scale > wide / 2 ? -LENS - away : away)), wide - LENS + 8), top = spot && Math.min(Math.max(-8, spot.y * scale - LENS / 2), Math.max(-8, tall - LENS + 8));

  return (
    <div className="rk-split">
      <div ref={room} className="rk-split-room">
        {size && (
          <div className="rk-split-picture" style={{ width: wide, height: tall }}>
            <div className="rk-split-hand" role="application" tabIndex={0} aria-label={`${label}. The arrow keys move the lens, Escape puts it away.`} onPointerMove={(event) => { if (event.pointerType === 'mouse' || event.buttons) move(event); }} onPointerDown={move} onPointerLeave={(event) => { if (event.pointerType === 'mouse') setSpot(null); }} onKeyDown={step} onWheel={(event) => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + (event.deltaY < 0 ? 1 : -1)))])}>
              <img src={before} alt="" draggable={false} />
              {after && <img src={after} alt="" draggable={false} style={{ clipPath: `inset(0 0 0 ${split}%)`, background: 'var(--squares)' }} />}
              {isMap && damage && <canvas ref={map} width={damage.columns} height={damage.rows} style={{ width: `${damage.columns * damage.size * ratio * scale}px`, height: `${damage.rows * damage.size * ratio * scale}px` }} />}
              {spot && worst && isMap && <i className="rk-split-worst" style={{ left: worst.x * ratio * scale, top: worst.y * ratio * scale, width: worst.size * ratio * scale, height: worst.size * ratio * scale }} />}
            </div>
            {after && <SplitLine value={split} onChange={setSplit} />}
            {spot && <div className="rk-split-lens" aria-hidden="true" style={{ left, top, width: LENS, height: LENS }}><canvas ref={lens} width={LENS * 2} height={LENS * 2} /><b>Before</b><b>After</b></div>}
          </div>
        )}
      </div>
      <div className="rk-split-tools">
        <span>Lens</span><div className="rk-dna-segment" role="group" aria-label="Strength of the lens">{ZOOMS.map((times) => <button key={times} type="button" aria-pressed={zoom === times} onClick={() => setZoom(times)}>{times}×</button>)}</div>
        <button type="button" className="rk-dna-button" disabled={!worst} onClick={showWorst}>Go to the worst place</button>
        <button type="button" className="rk-dna-button" aria-pressed={isMap} disabled={!damage} onClick={() => setIsMap(!isMap)}>Show all damage</button>
      </div>
    </div>
  );
}

/** The line between before and after. It is a slider, so keys move it too. */
export function SplitLine({ value, onChange }) {
  return <><i className="rk-split-line" aria-hidden="true" style={{ left: `${value}%` }} /><input className="rk-split-slider" type="range" min="0" max="100" step="0.5" value={value} aria-label="Line between before and after" onChange={(event) => onChange(Number(event.target.value))} /></>;
}
