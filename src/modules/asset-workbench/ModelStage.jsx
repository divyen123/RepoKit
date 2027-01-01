import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { SplitLine } from './PictureStage.jsx';
import { openModelStage } from './stage.js';

const TURNS = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };

/** A 3D model before and after. Drag turns both, the wheel goes closer, and the line shows more of one side. */
export default function ModelStage({ before, after, name, ref }) {
  const canvas = useRef(null), stage = useRef(null), [split, setSplit] = useState(50), [state, setState] = useState({ step: 'loading' }), [isOpen, setIsOpen] = useState(false);
  useImperativeHandle(ref, () => ({ poster: () => stage.current?.poster() }), []);
  useEffect(() => {
    let isOver = false, observer = null;
    openModelStage(canvas.current).then((opened) => {
      if (isOver) { opened.close(); return; }
      stage.current = opened;
      observer = new ResizeObserver(([{ contentRect }]) => opened.resize(contentRect.width, contentRect.height)); observer.observe(canvas.current);
      setIsOpen(true);
    }, () => { if (!isOver) setState({ step: 'failed', text: 'This browser can’t draw in 3D. The numbers beside it are still right.' }); });
    return () => { isOver = true; observer?.disconnect(); stage.current?.close(); stage.current = null; };
  }, []);
  useEffect(() => {
    if (!isOpen || !before) return;
    stage.current.show(0, before).then(() => { if (stage.current) setState({ step: 'ready', engine: stage.current.engine, drawn: stage.current.measure() }); }, (error) => setState({ step: 'failed', text: `The model can’t be shown: ${error.message}` }));
  }, [isOpen, before]);
  useEffect(() => { if (isOpen) stage.current.show(1, after).catch(() => {}); }, [isOpen, after]);
  useEffect(() => { stage.current?.setSplit(split / 100); }, [split, isOpen]);
  return (
    <div className="rk-split">
      <div className="rk-split-room rk-model">
        <canvas ref={canvas} role="application" tabIndex={0} aria-label={`${name}. The arrow keys turn it.`} onKeyDown={(event) => { const by = TURNS[event.key]; if (by) { event.preventDefault(); stage.current?.turn(...by); } }} />
        {after && state.step === 'ready' && <><SplitLine value={split} onChange={setSplit} /><b className="rk-model-side" data-side="before">Before</b><b className="rk-model-side" data-side="after">After</b></>}
        {state.step !== 'ready' && <p className="rk-fe-hint" role="status">{state.step === 'loading' ? 'Opening the model…' : state.text}</p>}
      </div>
      <div className="rk-split-tools"><span>Drag to turn it, scroll to go closer.</span>{state.drawn && <span className="rk-model-engine">Drawn with {state.engine}: {state.drawn.drawCalls} draw calls, {state.drawn.triangles.toLocaleString('en')} triangles</span>}</div>
    </div>
  );
}
