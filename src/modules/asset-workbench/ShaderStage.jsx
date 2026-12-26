import { useEffect, useRef, useState } from 'react';
import { flow } from '../../shaders/flow.js';
import { rim } from '../../shaders/rim.js';
import { ripples } from '../../shaders/ripples.js';
import { openShaderStage } from './stage.js';

const MAKERS = { flow, rim, ripples };

/** Runs a shader. It is the same code that the tuner gives away. */
export default function ShaderStage({ shader }) {
  const canvas = useRef(null), stage = useRef(null), first = useRef(shader), [text, setText] = useState('Opening the 3D view…'), { values } = shader;
  useEffect(() => {
    let isOver = false, observer = null;
    const { id, on, values: start } = first.current;
    openShaderStage(canvas.current, { on, make: MAKERS[id], values: start }).then((opened) => {
      if (isOver) { opened.close(); return; }
      stage.current = opened; setText(`Drawn with ${opened.engine}`);
      observer = new ResizeObserver(([{ contentRect }]) => opened.resize(contentRect.width, contentRect.height)); observer.observe(canvas.current);
    }, () => { if (!isOver) setText('This browser can’t draw in 3D. The code still works in others.'); });
    return () => { isOver = true; observer?.disconnect(); stage.current?.close(); stage.current = null; };
  }, []);
  useEffect(() => { stage.current?.set(values); }, [values]);
  return <><canvas ref={canvas} className="rk-shader" aria-label={shader.label} /><span className="rk-shader-engine" role="status">{text}</span></>;
}
