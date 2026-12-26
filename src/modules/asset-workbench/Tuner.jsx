import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { CURVES, curveAt, curveCode, gradientCode, gradientCss, GRADIENTS, SHADER_VALUES, SHADERS, shaderCode, SPACES } from '../../core/assets/tuner.js';
import { copyToClipboard } from '../../core/download.js';
import flow from '../../shaders/flow.js?raw';
import rim from '../../shaders/rim.js?raw';
import ripples from '../../shaders/ripples.js?raw';

const ShaderStage = lazy(() => import('./ShaderStage.jsx')), SOURCES = { flow, rim, ripples }, SIDE = 200, LOW = -0.6, HIGH = 1.6;
const yOf = (value) => (HIGH - value) / (HIGH - LOW) * SIDE * 1.4, round = (value) => Math.round(value * 100) / 100;

function Code({ list }) {
  const [shown, setShown] = useState(0), [isCopied, setIsCopied] = useState(false), at = Math.min(shown, list.length - 1), text = list[at][1];
  return (
    <section className="rk-tuner-code">
      <header><div className="rk-dna-segment" role="group" aria-label="Code for">{list.map(([name], i) => <button key={name} type="button" aria-pressed={i === at} onClick={() => setShown(i)}>{name}</button>)}</div><button type="button" className="rk-cta rk-ws-btn" onClick={async () => { setIsCopied((await copyToClipboard(text)).ok); setTimeout(() => setIsCopied(false), 1500); }}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy'}</button></header>
      <pre className="rk-scroll" tabIndex={0}><code>{text}</code></pre>
    </section>
  );
}

function Curve() {
  const [points, setPoints] = useState(CURVES[0][1]), [duration, setDuration] = useState(500), [round_, setRound] = useState(0), sheet = useRef(null), curve = `cubic-bezier(${points.join(', ')})`;
  const put = (i, x, y) => setPoints((old) => old.map((value, at) => (at === i * 2 ? round(Math.min(1, Math.max(0, x))) : at === i * 2 + 1 ? round(Math.min(HIGH, Math.max(LOW, y))) : value)));
  const drag = (i) => (event) => { if (!event.buttons) return; const box = sheet.current.getBoundingClientRect(); put(i, (event.clientX - box.left) / box.width, HIGH - (event.clientY - box.top) / box.height * (HIGH - LOW)); };
  const step = (i) => (event) => { const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[event.key]; if (by) { event.preventDefault(); put(i, points[i * 2] + by[0], points[i * 2 + 1] + by[1]); } };
  return (
    <>
      <div className="rk-tuner-show">
        <svg ref={sheet} className="rk-curve" viewBox={`0 0 ${SIDE} ${SIDE * 1.4}`} aria-label="Curve">
          <path className="rk-curve-frame" d={`M0 ${yOf(0)}H${SIDE}M0 ${yOf(1)}H${SIDE}`} />
          <path className="rk-curve-arm" d={`M0 ${yOf(0)}L${points[0] * SIDE} ${yOf(points[1])}M${SIDE} ${yOf(1)}L${points[2] * SIDE} ${yOf(points[3])}`} />
          <path className="rk-curve-line" d={`M${Array.from({ length: 61 }, (_, i) => `${i / 60 * SIDE} ${yOf(curveAt(points, i / 60)).toFixed(2)}`).join('L')}`} />
          {[0, 1].map((i) => <circle key={i} r="7" cx={points[i * 2] * SIDE} cy={yOf(points[i * 2 + 1])} role="slider" tabIndex={0} aria-label={`Handle ${i + 1}`} aria-valuetext={`${points[i * 2]}, ${points[i * 2 + 1]}`} aria-valuenow={points[i * 2]} aria-valuemin={0} aria-valuemax={1} onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={drag(i)} onKeyDown={step(i)} />)}
        </svg>
        <div className="rk-curve-try" key={round_} data-run={round_ > 0 || undefined} style={{ '--curve': curve, '--long': `${duration}ms` }}><i /><i /><i /></div>
        <button type="button" className="rk-dna-button" onClick={() => setRound(round_ + 1)}>Play it</button>
      </div>
      <aside>
        <fieldset><legend>Start from</legend><div className="rk-tuner-chips">{CURVES.map(([name, values]) => <button key={name} type="button" className="rk-dna-button" aria-pressed={values.join() === points.join()} onClick={() => { setPoints(values); setRound(round_ + 1); }}>{name}</button>)}</div></fieldset>
        <fieldset><legend>Time</legend><div className="rk-asset-range"><input type="range" min="100" max="2000" step="50" value={duration} aria-label="Time" onChange={(event) => setDuration(Number(event.target.value))} /><output>{duration} ms</output></div></fieldset>
        <Code list={curveCode({ points, duration })} />
      </aside>
    </>
  );
}

let nextStop = 4;
function Gradient() {
  const [gradient, setGradient] = useState({ kind: 'linear', angle: 135, space: 'oklch', stops: [{ id: 1, color: '#123a4a', at: 0 }, { id: 2, color: '#3f8fa5', at: 55 }, { id: 3, color: '#f2c48b', at: 100 }] }), set = (next) => setGradient({ ...gradient, ...next }), change = (id, next) => set({ stops: gradient.stops.map((stop) => (stop.id === id ? { ...stop, ...next } : stop)) });
  return (
    <>
      <div className="rk-tuner-show" data-full><div className="rk-gradient" style={{ background: gradientCss(gradient) }} /></div>
      <aside>
        <fieldset><legend>Kind</legend><div className="rk-dna-segment">{GRADIENTS.map((kind) => <button key={kind} type="button" aria-pressed={kind === gradient.kind} onClick={() => set({ kind })}>{{ linear: 'Line', radial: 'Circle', conic: 'Cone' }[kind]}</button>)}</div></fieldset>
        {gradient.kind !== 'radial' && <fieldset><legend>Direction</legend><div className="rk-asset-range"><input type="range" min="0" max="360" value={gradient.angle} aria-label="Direction" onChange={(event) => set({ angle: Number(event.target.value) })} /><output>{gradient.angle}°</output></div></fieldset>}
        <fieldset><legend>How colours mix</legend><div className="rk-dna-segment">{SPACES.map(([space, label]) => <button key={space} type="button" aria-pressed={space === gradient.space} title={space} onClick={() => set({ space })}>{label}</button>)}</div></fieldset>
        <fieldset><legend>Colours</legend><ul className="rk-tuner-stops">{gradient.stops.map(({ id, color, at }, i) => <li key={id}><input type="color" value={color} aria-label={`Colour ${i + 1}`} onChange={(event) => change(id, { color: event.target.value })} /><input type="range" min="0" max="100" value={at} aria-label={`Place of colour ${i + 1}`} onChange={(event) => change(id, { at: Number(event.target.value) })} /><output>{at}%</output><button type="button" className="rk-ws-icon-btn" aria-label={`Remove colour ${i + 1}`} disabled={gradient.stops.length < 3} onClick={() => set({ stops: gradient.stops.filter((stop) => stop.id !== id) })}><Trash2 aria-hidden="true" /></button></li>)}</ul>{gradient.stops.length < 8 && <button type="button" className="rk-dna-button" onClick={() => set({ stops: [...gradient.stops, { id: nextStop++, color: '#ffffff', at: 50 }] })}><Plus aria-hidden="true" /> Add a colour</button>}</fieldset>
        <Code list={gradientCode(gradient)} />
      </aside>
    </>
  );
}

function Shader() {
  const [id, setId] = useState('flow'), [all, setAll] = useState(() => Object.fromEntries(SHADERS.map((shader) => [shader.id, shader.values]))), shader = { ...SHADERS.find((item) => item.id === id), values: all[id] }, set = (next) => setAll({ ...all, [id]: { ...all[id], ...next } });
  return (
    <>
      <div className="rk-tuner-show" data-full><Suspense fallback={<p className="rk-fe-hint" role="status">Opening the 3D view…</p>}><ShaderStage key={id} shader={shader} /></Suspense></div>
      <aside>
        <fieldset><legend>Shader</legend><div className="rk-tuner-chips">{SHADERS.map((item) => <button key={item.id} type="button" className="rk-dna-button" aria-pressed={item.id === id} onClick={() => setId(item.id)}>{item.label}</button>)}</div></fieldset>
        <fieldset><legend>Colours</legend><div className="rk-tuner-pair">{[['low', 'Dark'], ['high', 'Light']].map(([name, label]) => <label key={name}><input type="color" value={shader.values[name]} onChange={(event) => set({ [name]: event.target.value })} /> {label}</label>)}</div></fieldset>
        {SHADER_VALUES.map(([name, label, min, max, step]) => <fieldset key={name}><legend>{label}</legend><div className="rk-asset-range"><input type="range" min={min} max={max} step={step} value={shader.values[name]} aria-label={label} onChange={(event) => set({ [name]: Number(event.target.value) })} /><output>{shader.values[name]}</output></div></fieldset>)}
        <Code list={shaderCode(shader, SOURCES[id])} />
      </aside>
    </>
  );
}

const TABS = [['curve', 'Curve', Curve], ['gradient', 'Gradient', Gradient], ['shader', 'Shader', Shader]];
/** Curves, gradients and shaders to try by hand, with code to paste. */
export default function Tuner() {
  const [tab, setTab] = useState('curve'), Shown = TABS.find(([id]) => id === tab)[2];
  return <div className="rk-tuner"><div className="rk-fe-tabs" role="tablist" aria-label="Tuner">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`rk-tuner-${id}`} aria-selected={id === tab} aria-controls="rk-tuner-panel" onClick={() => setTab(id)}>{label}</button>)}</div><div id="rk-tuner-panel" role="tabpanel" aria-labelledby={`rk-tuner-${tab}`}><Shown /></div></div>;
}
