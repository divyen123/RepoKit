import { ArrowRight, ArrowUpRight, Layers, Moon, RotateCcw, Sun } from 'lucide-react';
import { useState } from 'react';
import { SURFACES, SURFACE_PRESETS, initialSurface, shadowCss, surfaceFill, surfaceInk } from '../../core/assets/surfaces.js';
import { surfaceCode, surfaceCss } from '../../core/assets/surfaceCode.js';
import { BackgroundControls, BorderControls, GlassControls, ShadowControls } from './SurfaceControls.jsx';
import { Code } from './TunerControls.jsx';
import './surfaces.css';

const controls = { shadow: ShadowControls, border: BorderControls, glass: GlassControls, background: BackgroundControls };

function swatch(kind, value) {
  if (kind === 'shadow') {
    const layers = value.layers.map((layer) => ({ ...layer, x: layer.x / 3, y: layer.y / 3, blur: layer.blur / 3, spread: layer.spread / 3 }));
    return { boxShadow: shadowCss({ layers }) };
  }
  if (kind === 'background') return { background: surfaceFill({ ...value, size: value.mode === 'mesh' ? value.size : value.size / 3, weight: value.weight / 2 }) };
  if (kind === 'glass') return { background: surfaceFill(null, value) };
  if (['animated', 'gradient'].includes(value.mode)) {
    const paint = value.mode === 'animated' ? `conic-gradient(${value.color}, ${value.end}, ${value.color})` : `linear-gradient(120deg, ${value.color}, ${value.end})`;
    return { background: `linear-gradient(#fff,#fff) padding-box, ${paint} border-box`, border: '3px solid transparent' };
  }
  return { border: `2px ${value.mode === 'dashed' ? 'dashed' : 'solid'} ${value.color}`, boxShadow: value.mode === 'glow' ? `0 0 8px ${value.color}` : 'none' };
}

function Examples({ kind, value, choose }) {
  return (
    <fieldset>
      <legend>{kind === 'shadow' || kind === 'glass' ? 'Start from' : 'Kind'}</legend>
      <div className="rk-fx-options" data-kind={kind}>
        {SURFACE_PRESETS[kind].map(([label, item]) => (
          <button key={label} type="button" aria-pressed={item.mode ? item.mode === value.mode : item === value} onClick={() => choose(item)}>
            <span aria-hidden="true"><i style={swatch(kind, item)} /></span>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Stage({ kind, value }) {
  const [shape, setShape] = useState(kind === 'background' ? 'Canvas' : 'Card');
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const canvas = shape === 'Canvas';
  const color = surfaceInk({ foreground: dark ? '#f4f5ff' : '#141b35', [kind + 'Effect']: value });
  return (
    <div className="rk-tuner-show rk-fx-stage" data-dark={dark} data-kind={kind} data-full>
      <style>{surfaceCss(kind, value, 'rk-fx-example')}</style>
      <div className="rk-fx-toolbar">
        <div className="rk-dna-segment" role="group" aria-label="Preview shape">
          {['Card', 'Button', kind === 'background' ? 'Canvas' : 'Square'].map((item) => (
            <button key={item} type="button" aria-pressed={shape === item} onClick={() => setShape(item)}>{item}</button>
          ))}
        </div>
        {!canvas && <button className="rk-ws-icon-btn" type="button" aria-label="Dark preview" title="Dark preview"
          aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? <Sun /> : <Moon />}</button>}
      </div>
      <div className="rk-fx-example" data-shape={shape} style={{ color }} aria-hidden="true">
        {shape === 'Card' && <>
          <div><span><Layers /></span><ArrowUpRight /></div>
          <strong>Design library</strong>
          <small>12 categories · 60 components</small>
        </>}
        {shape === 'Button' && <>Get started <ArrowRight /></>}
      </div>
    </div>
  );
}

export default function SurfaceTuner({ kind, current, change, apply }) {
  const value = current ?? initialSurface(kind), Controls = controls[kind];
  const [reset, setReset] = useState(0);
  function choose(item) {
    change(item);
    setReset((n) => n + 1);
  }
  return (
    <>
      <Stage kind={kind} value={value} />
      <aside className="rk-fx-controls rk-scroll" aria-label={`${SURFACES[kind]} settings`}>
        <div className="rk-fx-actions">
          <button type="button" className="rk-ws-ghost-btn" onClick={() => choose(initialSurface(kind))}><RotateCcw aria-hidden="true" />Reset</button>
          <button type="button" className="rk-cta rk-ws-btn" onClick={() => apply(value)}>Apply to component <ArrowRight aria-hidden="true" /></button>
        </div>
        <Examples kind={kind} value={value} choose={choose} />
        <Controls key={reset} value={value} edit={(patch) => change({ ...value, ...patch })} />
        {value.mode === 'animated' && <p className="rk-fx-note">The border stays still when reduced motion is enabled.</p>}
        <Code id={kind} list={surfaceCode(kind, value)} />
      </aside>
    </>
  );
}
