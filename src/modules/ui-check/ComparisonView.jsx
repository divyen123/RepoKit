import { useEffect, useRef, useState } from 'react';
import { rectangle } from '../../core/page/visualDiff.js';
import { paintComparison } from '../../page/visual.js';

function point(event, w, h) {
  const bounds = event.currentTarget.getBoundingClientRect();
  const coordinate = (offset, size, pixels) => Math.round(Math.min(1, Math.max(0, offset / size)) * pixels);
  return { x: coordinate(event.clientX - bounds.left, bounds.width, w), y: coordinate(event.clientY - bounds.top, bounds.height, h) };
}

export default function ComparisonView({ before, after, result, ignore, onIgnore }) {
  const baseline = useRef(null), output = useRef(null);
  const [split, setSplit] = useState(50), [mode, setMode] = useState('changes');
  const [drag, setDrag] = useState(null);
  const width = Math.max(before?.width || 0, after?.width || 0), height = Math.max(before?.height || 0, after?.height || 0);
  const both = !!(before && after), slider = both && mode === 'slider';
  useEffect(() => {
    paintComparison(output.current, before, after, result, !slider);
    if (!slider) return;
    const canvas = baseline.current;
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(before.canvas, 0, 0);
  }, [before, after, result, width, height, slider]);

  function move(event, end) {
    if (!drag || event.pointerId !== drag.id) return;
    const current = point(event, width, height);
    if (slider) setSplit(Math.round(100 * current.x / width));
    else if (end) {
      const area = rectangle(drag.start, current);
      if (area.width && area.height) onIgnore([...ignore, area]);
    }
    setDrag(end ? null : { ...drag, current });
  }
  const overlays = drag && !slider ? [...ignore, rectangle(drag.start, drag.current)] : ignore;
  return <>
    {both && <>
      <div className="rk-dna-segment" aria-label="Comparison view" role="group">
        {['changes', 'slider', 'ignore'].map((id, i) => <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
          {['Changes', 'Before / after', 'Ignore area'][i]}
        </button>)}
      </div>
      {slider && <label className="rk-visual-slider">Baseline<input type="range" min="0" max="100" aria-label="Before and after split" value={split} onChange={(e) => setSplit(Number(e.target.value))} />Current</label>}
      {mode === 'ignore' && <p>Drag a box over a changing date or other area to exclude it from the score.</p>}
    </>}
    <div className="rk-visual-image" data-mode={both ? mode : 'single'} style={{ aspectRatio: width + ' / ' + height, maxWidth: width }}
      onPointerDown={(event) => {
        if (!both || mode === 'changes' || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = point(event, width, height);
        if (slider) setSplit(Math.round(100 * start.x / width));
        setDrag({ id: event.pointerId, start, current: start });
      }}
      onPointerMove={(event) => move(event, false)} onPointerUp={(event) => move(event, true)} onPointerCancel={() => setDrag(null)}>
      <canvas ref={output} aria-label="Screenshot comparison" />
      {slider && <>
        <canvas ref={baseline} aria-label="Baseline layer" style={{ clipPath: 'inset(0 ' + (100 - split) + '% 0 0)' }} />
        <i style={{ left: split + '%' }} />
      </>}
      {overlays.map((area, i) => <span key={i} style={{ left: area.x / width * 100 + '%', top: area.y / height * 100 + '%',
        width: area.width / width * 100 + '%', height: area.height / height * 100 + '%' }} />)}
    </div>
  </>;
}
