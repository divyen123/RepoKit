import { Activity, ArrowDownToLine, ArrowUpFromLine, GalleryHorizontalEnd, Layers, Magnet, MousePointerClick, MoveUp, RotateCcw, Sparkles, Trash2, Waves } from 'lucide-react';
import { CURVES } from '../../../core/assets/tuner.js';
import { editFrame, frameLimits, LIMITS, MOTION_PRESETS, removeFrame, TRIGGERS } from '../../../core/assets/motion/timeline.js';

const icons = [ArrowUpFromLine, ArrowDownToLine, MoveUp, MousePointerClick, GalleryHorizontalEnd, Magnet, Layers, Waves, Activity, Sparkles, GalleryHorizontalEnd];
const fields = [
  ['x', 'Move X', -180, 180, 'px'], ['y', 'Move Y', -180, 180, 'px'], ['scale', 'Scale', 20, 180, '%'],
  ['rotate', 'Rotation', -360, 360, '°'], ['turn', '3D turn', -360, 360, '°'], ['opacity', 'Opacity', 0, 100, '%'],
];

function Slider({ label, value, set, limits, step = 1, unit = 'ms' }) {
  return (
    <label className="rk-motion-slider">
      <span>{label}</span>
      <input type="range" aria-label={label} min={limits[0]} max={limits[1]} step={step} value={value} onChange={(e) => set(Number(e.target.value))} />
      <output>{value}{unit}</output>
    </label>
  );
}

export function Presets({ motion, choose }) {
  return (
    <fieldset>
      <legend>Start from</legend>
      <div className="rk-tuner-chips rk-motion-presets">
        {MOTION_PRESETS.map((item, index) => {
          const Icon = icons[index];
          return <button key={item.kind} type="button" className="rk-dna-button" aria-pressed={motion.kind === item.kind}
            onClick={() => choose(item)}><Icon aria-hidden="true" /> {item.label}</button>;
        })}
      </div>
    </fieldset>
  );
}

export function Timing({ motion, update, openCurve }) {
  const selected = CURVES.find(([, values]) => values.join() === motion.points.join())?.[0] || 'Custom';
  const timing = (key, label) => <Slider label={label} value={motion[key]} limits={LIMITS[key]} step={key === 'repeat' ? 1 : 10}
    unit={key === 'repeat' ? '×' : 'ms'} set={(n) => update({ [key]: n })} />;
  return (
    <section className="rk-motion-settings">
      {motion.kind === 'flip' && <label>Back text
        <input type="text" maxLength={80} className="rk-ws-input" value={motion.back} onChange={(e) => update({ back: e.target.value })} />
      </label>}
      <div className="rk-motion-pair">
        <label>Trigger
          <select className="rk-ws-input" aria-label="Trigger" value={motion.trigger} onChange={(e) => update({ trigger: e.target.value })}>
            {Object.entries(TRIGGERS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>Easing
          <select className="rk-ws-input" aria-label="Easing" value={selected}
            onChange={(e) => update({ points: CURVES.find(([name]) => name === e.target.value)[1] })}>
            {selected === 'Custom' && <option disabled>Custom</option>}
            {CURVES.map(([name]) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className="rk-motion-row">
        <button className="rk-dna-button" type="button" onClick={openCurve}>Open Curve Tuner</button>
        <code>{motion.points.join(', ')}</code>
      </div>
      {timing('duration', 'Duration')}
      {timing('delay', 'Delay')}
      {motion.kind === 'stagger' && timing('stagger', 'Stagger')}
      {!motion.loop && timing('repeat', 'Repeat')}
      <label className="rk-motion-check"><input type="checkbox" checked={motion.loop} onChange={(e) => update({ loop: e.target.checked })} /> Loop continuously</label>
    </section>
  );
}

export function Keyframe({ motion, index, edit, select }) {
  const { frames } = motion, frame = frames[index];
  const change = (patch) => edit(editFrame(frames, index, patch), index);
  const inner = index > 0 && index < frames.length - 1;
  return (
    <section className="rk-motion-settings">
      <div className="rk-motion-row">
        <b>Keyframe {index + 1} · {frame.at}%</b>
        <button className="rk-ws-ghost-btn" type="button" title="Restore neutral values"
          onClick={() => change({ x: 0, y: 0, scale: 100, rotate: 0, turn: 0, opacity: 100 })}><RotateCcw /> Neutral</button>
        <button type="button" className="rk-ws-icon-btn" disabled={!inner} aria-label="Remove keyframe" title="Remove keyframe"
          onClick={() => edit(removeFrame(frames, index), index - 1)}><Trash2 /></button>
      </div>
      <div className="rk-motion-points" role="group" aria-label="Select keyframe">
        {frames.map(({ at }, i) => <button key={i} type="button" className="rk-dna-button" aria-pressed={i === index} onClick={() => select(i)}>{at}%</button>)}
      </div>
      {inner && <Slider label="Position" value={frame.at} limits={frameLimits(frames, index)} unit="%" set={(at) => change({ at })} />}
      {fields.map(([id, label, min, max, unit]) => <Slider key={id} label={label} limits={[min, max]} unit={unit}
        value={frame[id]} set={(n) => change({ [id]: n })} />)}
    </section>
  );
}
