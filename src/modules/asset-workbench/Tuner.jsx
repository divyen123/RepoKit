import { RotateCcw } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { CURVES, curveAt, curveCode, SHADER_VALUES, SHADERS, shaderCode } from '../../core/assets/tuner.js';
import GradientTuner from './GradientTuner.jsx';
import { Code, Range } from './TunerControls.jsx';
import { SURFACES } from '../../core/assets/surfaces.js';
import { MOTION_PRESETS } from '../../core/assets/motion/timeline.js';

const ShaderStage = lazy(() => import('./ShaderStage.jsx'));
const SceneTuner = lazy(() => import('./scenes/SceneTuner.jsx'));
const SurfaceTuner = lazy(() => import('./SurfaceTuner.jsx'));
const MotionDesigner = lazy(() => import('./motion/MotionDesigner.jsx'));
const sources = import.meta.glob('../../shaders/*.js', { eager: true, query: '?raw', import: 'default' });
const SIDE = 200, LOW = -0.6, HIGH = 1.6;
const yOf = (value) => (HIGH - value) / (HIGH - LOW) * SIDE * 1.4, round = (value) => Math.round(value * 100) / 100;

function Coordinate({ label, value, onChange }) {
  const horizontal = label[0] === 'X';
  const [draft, setDraft] = useState(null);
  function finish() {
    if (draft !== null && draft.trim() && Number.isFinite(Number(draft))) onChange(Number(draft));
    setDraft(null);
  }
  return (
    <label>{label}
      <input type="number" min={horizontal ? 0 : LOW} max={horizontal ? 1 : HIGH} step="0.01" value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)} onBlur={finish}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </label>
  );
}

function Curve({ tools, change, useInMotion }) {
  const { points, duration } = tools.curve;
  const setPoints = (points) => change({ curve: { points, duration } });
  const [round_, setRound] = useState(0), sheet = useRef(null), curve = `cubic-bezier(${points.join(', ')})`;
  const put = (i, x, y) => setPoints(points.map((value, at) => (at === i * 2 ? round(Math.min(1, Math.max(0, x))) : at === i * 2 + 1 ? round(Math.min(HIGH, Math.max(LOW, y))) : value)));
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
        <fieldset>
          <legend>Start from</legend>
          <div className="rk-tuner-chips">
            {CURVES.map(([name, values]) => (
              <button key={name} type="button" className="rk-dna-button" aria-pressed={values.join() === points.join()}
                onClick={() => { setPoints(values); setRound(round_ + 1); }}>
                <svg aria-hidden="true" viewBox="-2 -4 24 28" className="rk-curve-symbol">
                  <path d={`M0 20 C${values[0] * 20} ${20 - values[1] * 20},${values[2] * 20} ${20 - values[3] * 20},20 0`} />
                </svg>
                {name}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Control points</legend>
          <div className="rk-tuner-coordinates">
            {['X1', 'Y1', 'X2', 'Y2'].map((label, i) => (
              <Coordinate key={label} label={label} value={points[i]} onChange={(value) =>
                put(Math.floor(i / 2), i % 2 ? points[i - 1] : value, i % 2 ? value : points[i + 1])} />
            ))}
          </div>
        </fieldset>
        <Range name="Time" min={100} max={2000} step={50} value={duration} unit=" ms" onChange={(duration) => change({ curve: { points, duration } })} />
        <button type="button" className="rk-dna-button" onClick={useInMotion}>Use easing in Motion</button>
        <Code id="curve" list={curveCode({ points, duration })} />
      </aside>
    </>
  );
}

function Shader({ active, tools, change }) {
  const { interactive, scene, shader: { id = SHADERS[0].id, drafts } } = tools;
  const preset = SHADERS.find((item) => item.id === id), shader = drafts[id] || preset;
  const set = (next) => change({ shader: { id, drafts: { ...drafts, [id]: { ...preset, values: { ...shader.values, ...next } } } } });
  const library = (
    <div className="rk-dna-segment" role="group" aria-label="Shader library">
      <button type="button" aria-pressed={!interactive} onClick={() => change({ interactive: false })}>Shaders</button>
      <button type="button" aria-pressed={interactive} onClick={() => change({ interactive: true })}>Interactive &amp; 3D</button>
    </div>
  );
  if (interactive) return (
    <Suspense fallback={<p role="status">Opening scenes…</p>}>
      <SceneTuner active={active} scenes={scene} change={(scene) => change({ scene })}>{library}</SceneTuner>
    </Suspense>
  );
  return (
    <>
      <div className="rk-tuner-show" data-full>
        {active && <Suspense fallback={<p className="rk-fe-hint" role="status">Opening the 3D view…</p>}><ShaderStage shader={shader} /></Suspense>}
      </div>
      <aside>
        {library}
        <fieldset>
          <legend>Shader</legend>
          <div className="rk-tuner-chips rk-shader-choices">
            {SHADERS.map((item) => (
              <button key={item.id} type="button" className="rk-dna-button" aria-pressed={item.id === id} onClick={() => change({ shader: { id: item.id, drafts } })}>
                <i data-effect={item.id} aria-hidden="true" style={{ '--low': (drafts[item.id] || item).values.low, '--high': (drafts[item.id] || item).values.high }} />
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Colours</legend>
          <div className="rk-tuner-pair">
            {[['low', 'Dark'], ['high', 'Light']].map(([name, label]) => (
              <label key={name}><input type="color" value={shader.values[name]} onChange={(event) => set({ [name]: event.target.value })} /> {label}</label>
            ))}
            <button type="button" className="rk-ws-ghost-btn" onClick={() => set(preset.values)}><RotateCcw aria-hidden="true" /> Reset</button>
          </div>
        </fieldset>
        {SHADER_VALUES.map(([name, label, min, max, step]) => (
          <Range key={name} name={label} min={id === 'flare' && name === 'size' ? 1 : min} max={max}
            step={id === 'flare' && name === 'size' ? 1 : step} value={shader.values[name]} onChange={(value) => set({ [name]: value })} />
        ))}
        <Code id={id} list={shaderCode(shader, sources[`../../shaders/${id}.js`])} />
      </aside>
    </>
  );
}

const TABS = [['curve', 'Curve', Curve], ['gradient', 'Gradient', GradientTuner], ['shader', 'Shader', Shader], ...Object.entries(SURFACES), ['motion', 'Motion']];
/** Retain edits when switching tools. Only the visible shader needs a renderer. */
export default function Tuner({ shown, active, tools, change, apply }) {
  const { tab, motion = MOTION_PRESETS[0] } = tools;
  const select = (tab) => change({ tab });
  function useInMotion() {
    change({ motion: { ...motion, points: tools.curve.points }, tab: 'motion' });
  }
  return (
    <div className="rk-tuner" hidden={!shown}>
      <div className="rk-fe-tabs" role="tablist" aria-label="Tuner">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`rk-tuner-${id}`} aria-selected={id === tab}
            aria-controls={`rk-tuner-panel-${id}`} onClick={() => select(id)}>{label}</button>
        ))}
      </div>
      {TABS.map(([id, , Tool]) => (
        <div key={id} id={`rk-tuner-panel-${id}`} role="tabpanel" aria-labelledby={`rk-tuner-${id}`} hidden={tab !== id}>
          {Tool ? <Tool active={active && shown && tab === id} tools={tools} change={change} useInMotion={useInMotion} /> : shown && tab === id && (
            <Suspense fallback={<p role="status">Opening tuner…</p>}>
              {id === 'motion'
                ? <MotionDesigner motion={motion} active={active} change={(value) => change({ motion: value })}
                  openCurve={() => select('curve')} apply={apply} />
                : <SurfaceTuner kind={id} current={tools[id]} change={(value) => change({ [id]: value })} apply={apply} />}
            </Suspense>
          )}
        </div>
      ))}
    </div>
  );
}
