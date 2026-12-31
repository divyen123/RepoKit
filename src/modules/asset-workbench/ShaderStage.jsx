import { useEffect, useRef, useState } from 'react';
import { openShaderStage } from './stage.js';

const modules = import.meta.glob('../../shaders/*.js', { eager: true });

/** The same shader files supply the live preview and the downloadable source. */
export default function ShaderStage({ shader }) {
  const canvas = useRef(null), [stage, setStage] = useState(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let isOver = false, observer, active;
    openShaderStage(canvas.current).then((opened) => {
      if (isOver) { opened.close(); return; }
      active = opened;
      setStage(opened);
      observer = new ResizeObserver(([{ contentRect }]) => opened.resize(contentRect.width, contentRect.height));
      observer.observe(canvas.current);
    }, () => { if (!isOver) setFailed(true); });
    return () => { isOver = true; observer?.disconnect(); active?.close(); };
  }, []);
  useEffect(() => {
    stage?.set(shader, modules[`../../shaders/${shader.id}.js`][shader.id]);
  }, [shader, stage]);
  const text = failed ? '3D is unavailable in this browser. You can still export the code.' : stage ? `Drawn with ${stage.engine}` : 'Opening the 3D view…';
  return <><canvas ref={canvas} className="rk-shader" aria-label={shader.label} /><span className="rk-shader-engine" role="status">{text}</span></>;
}
