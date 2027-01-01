import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { editLayers, LAYER_LIMIT } from '../../core/assets/surfaces.js';
import { Range } from './TunerControls.jsx';

function Colour({ name, value, change }) {
  const [draft, setDraft] = useState(null);
  return (
    <div className="rk-fx-colour">
      <span>{name}</span>
      <div>
        <input type="color" aria-label={name} value={value} onChange={(e) => change(e.target.value)} />
        <input type="text" aria-label={name + ' hex'} spellCheck={false} maxLength={7} value={draft ?? value}
          onBlur={() => setDraft(null)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            if (/^#?[\da-f]{6}$/i.test(text)) change('#' + text.slice(-6).toLowerCase());
          }} />
      </div>
    </div>
  );
}

function fields(value, edit) {
  const colour = (key, name) => <Colour name={name} value={value[key]} change={(color) => edit({ [key]: color })} />;
  const slider = (key, name, max, unit = 'px', min = 0, step = 1) => (
    <Range name={name} min={min} max={max} step={step} unit={unit} value={value[key]} onChange={(n) => edit({ [key]: n })} />
  );
  return { colour, slider };
}

export function ShadowControls({ value: { layers }, edit }) {
  const [selected, select] = useState(0);
  const at = Math.min(selected, layers.length - 1), layer = layers[at];
  function change(action, next = at) {
    edit({ layers: editLayers(layers, at, action) });
    select(next);
  }
  const { colour, slider } = fields(layer, change);
  return (
    <>
      <fieldset>
        <legend>Layers · front to back</legend>
        <div className="rk-fx-layers">
          {layers.map((item, i) => (
            <button type="button" className="rk-dna-button" key={i} aria-label={`Layer ${i + 1}`}
              aria-pressed={i === at} onClick={() => select(i)}>
              <i style={{ background: item.color }} />{i + 1}
            </button>
          ))}
          <button type="button" className="rk-dna-button" disabled={layers.length >= LAYER_LIMIT}
            onClick={() => change('add', layers.length)}><Plus aria-hidden="true" /> Add layer</button>
        </div>
      </fieldset>
      <div className="rk-fx-layer-head">
        <b>Layer {at + 1}</b>
        <label><input type="checkbox" checked={layer.inset} onChange={(e) => change({ inset: e.target.checked })} /> Inset</label>
        <button type="button" className="rk-ws-icon-btn" aria-label="Bring layer forward" title="Bring forward"
          disabled={!at} onClick={() => change('up', at - 1)}><ArrowUp /></button>
        <button type="button" className="rk-ws-icon-btn" aria-label="Send layer backward" title="Send backward"
          disabled={at === layers.length - 1} onClick={() => change('down', at + 1)}><ArrowDown /></button>
        <button type="button" className="rk-ws-icon-btn" aria-label="Remove layer" title="Remove layer"
          disabled={layers.length === 1} onClick={() => change('remove', Math.max(0, at - 1))}><Trash2 /></button>
      </div>
      <div className="rk-fx-fields">
        {colour('color', 'Shadow colour')}{slider('opacity', 'Opacity', 100, '%')}
        {slider('x', 'Horizontal offset', 100, 'px', -100)}{slider('y', 'Vertical offset', 100, 'px', -100)}
        {slider('blur', 'Blur', 150)}{slider('spread', 'Spread', 80, 'px', -60)}
      </div>
    </>
  );
}

export function GlassControls({ value, edit }) {
  const { colour, slider } = fields(value, edit);
  return (
    <>
      <div className="rk-fx-fields">
        {colour('tint', 'Tint')}{slider('opacity', 'Tint opacity', 100, '%')}
        {slider('blur', 'Blur', 60)}{slider('saturation', 'Saturation', 250, '%')}
      </div>
      {slider('noise', 'Noise', 40, '%')}
      <p className="rk-fx-note">Place the glass over a pattern or image to see the blur. Lower tint opacity lets more of it show through.</p>
    </>
  );
}

export function BorderControls({ value, edit }) {
  const { colour, slider } = fields(value, edit);
  const gradient = ['gradient', 'animated'].includes(value.mode);
  return (
    <div className="rk-fx-fields">
      {colour('color', gradient ? 'Start colour' : 'Border colour')}
      {gradient && colour('end', 'End colour')}
      {slider('width', 'Width', 12, 'px', 1)}
      {slider('radius', 'Radius', 64)}
      {gradient && slider('angle', 'Angle', 360, '°')}
      {value.mode === 'animated' && slider('speed', 'Time per turn', 12, ' s', 0.5, 0.5)}
      {value.mode === 'glow' && slider('glow', 'Glow blur', 64)}
    </div>
  );
}

export function BackgroundControls({ value, edit }) {
  const { colour, slider } = fields(value, edit);
  const mesh = value.mode === 'mesh', wave = value.mode === 'waves';
  return (
    <div className="rk-fx-fields">
      {colour('base', 'Base colour')}{colour('color', mesh ? 'First colour' : 'Pattern colour')}
      {mesh && colour('second', 'Second colour')}{mesh && colour('third', 'Third colour')}
      {slider('opacity', 'Pattern opacity', 100, '%')}
      {mesh ? slider('size', 'Blend radius', 140, '%', 20) : slider('size', wave ? 'Wavelength' : 'Spacing', wave ? 180 : 96, 'px', wave ? 32 : 12, wave ? 2 : 1)}
      {mesh ? <>{slider('x', 'Centre X', 100, '%')}{slider('y', 'Centre Y', 100, '%')}</>
        : slider('weight', value.mode === 'dots' ? 'Dot radius' : 'Line width', 5, 'px', 0.5, 0.5)}
    </div>
  );
}
