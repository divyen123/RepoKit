import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_GRADIENT, GRADIENT_KINDS, GRADIENTS, gradientCode, gradientCss, PALETTES, paletteStops, SPACES } from '../../core/assets/tuner.js';
import { Code, Range } from './TunerControls.jsx';

function Stops({ stops, onChange }) {
  function edit(id, patch) {
    onChange(stops.map((stop) => stop.id === id ? { ...stop, ...patch } : stop));
  }
  function add() {
    const id = Math.max(...stops.map((stop) => stop.id)) + 1;
    onChange([...stops, { id, color: '#ffffff', at: 50 }]);
  }
  return (
    <fieldset>
      <legend>Colours</legend>
      <ul className="rk-tuner-stops">
        {stops.map(({ id, color, at }, i) => (
          <li key={id}>
            <input type="color" value={color} aria-label={`Colour ${i + 1}`} onChange={(event) => edit(id, { color: event.target.value })} />
            <input type="range" min="0" max="100" value={at} aria-label={`Place of colour ${i + 1}`} onChange={(event) => edit(id, { at: Number(event.target.value) })} />
            <output>{at}%</output>
            <button type="button" className="rk-ws-icon-btn" aria-label={`Remove colour ${i + 1}`} disabled={stops.length < 3} onClick={() => onChange(stops.filter((stop) => stop.id !== id))}>
              <Trash2 aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {stops.length < 8 && <button type="button" className="rk-dna-button" onClick={add}><Plus aria-hidden="true" /> Add a colour</button>}
    </fieldset>
  );
}

export default function GradientTuner() {
  const [gradient, setGradient] = useState(DEFAULT_GRADIENT);
  const { kind, angle, space, stops, x, y, repeats } = gradient;
  const { shape, repeat } = GRADIENT_KINDS[kind];
  const set = (patch) => setGradient((old) => ({ ...old, ...patch }));
  return (
    <>
      <div className="rk-tuner-show" data-full><div className="rk-gradient" style={{ background: gradientCss(gradient) }} /></div>
      <aside>
        <fieldset>
          <legend>Kind</legend>
          <div className="rk-tuner-chips rk-gradient-kinds">
            {GRADIENTS.map((id) => (
              <button key={id} type="button" className="rk-dna-button" aria-pressed={kind === id} onClick={() => set({ kind: id })}>
                <i aria-hidden="true" style={{ background: gradientCss({ ...gradient, kind: id, x: 50, y: 50, repeats: 3 }) }} />{GRADIENT_KINDS[id].label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Palette</legend>
          <div className="rk-tuner-palettes">
            {PALETTES.map(([name, colors, positions]) => (
              <button key={name} type="button" title={name} aria-label={name}
                aria-pressed={stops.length === colors.length && stops.every(({ color }, i) => color === colors[i])}
                style={{ background: `linear-gradient(105deg, ${colors.join(',')})` }}
                onClick={() => set({ stops: paletteStops(colors, positions) })} />
            ))}
          </div>
        </fieldset>
        {shape !== 'radial' && <Range name="Direction" max={360} value={angle} unit="°" onChange={(angle) => set({ angle })} />}
        {shape !== 'linear' && <div className="rk-tuner-center">
          <Range name="Centre X" max={100} value={x} unit="%" onChange={(x) => set({ x })} />
          <Range name="Centre Y" max={100} value={y} unit="%" onChange={(y) => set({ y })} />
        </div>}
        {repeat && <Range name="Repeats" min={2} max={24} value={repeats} onChange={(repeats) => set({ repeats })} />}
        <fieldset>
          <legend>How colours mix</legend>
          <div className="rk-dna-segment">
            {SPACES.map(([id, label]) => <button key={id} type="button" aria-pressed={space === id} title={id} onClick={() => set({ space: id })}>{label}</button>)}
          </div>
        </fieldset>
        <Stops stops={stops} onChange={(stops) => set({ stops })} />
        <Code id={kind} list={gradientCode(gradient)} />
      </aside>
    </>
  );
}
