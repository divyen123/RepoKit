import { FRAME_RATES, RESOLUTIONS, SHAPES } from '../../../core/assets/scenes/catalog.js';

function Slider({ label, min, max, step, value, unit, change }) {
  return (
    <label className="rk-scene-slider">
      <span>{label}</span>
      <input type="range" aria-label={label} value={value} min={min} max={max} step={step} onChange={(e) => change(Number(e.target.value))} />
      <output>{value}{unit}</output>
    </label>
  );
}

export default function SceneSettings({ preset, settings, update }) {
  const [label, min, max, step] = preset.control;
  function range(key, name, low, high, by, unit = '') {
    return <Slider label={name} min={low} max={high} step={by} value={settings[key]} unit={unit} change={(n) => update({ [key]: n })} />;
  }
  return (
    <>
      <div className="rk-scene-colours">
        {[['base', 'Base'], ['tint', 'Tint'], ['highlight', 'Highlight']].map(([id, name]) => (
          <label key={id}><input type="color" value={settings[id]} onChange={(e) => update({ [id]: e.target.value })} /> {name}</label>
        ))}
      </div>
      {settings.text != null && <label className="rk-scene-text">{settings.id === 'liquid' ? 'Button label' : 'Card title'}
        <input type="text" className="rk-ws-input" maxLength={28} value={settings.text} onChange={(e) => update({ text: e.target.value })} />
      </label>}
      {settings.shape && <label className="rk-scene-text">Shape
        <select className="rk-ws-input" aria-label="Shape" value={settings.shape} onChange={(e) => update({ shape: e.target.value })}>
          {SHAPES.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>}
      <div className="rk-scene-settings">
        {settings.radius != null && range('radius', 'Corner radius', 0, 48, 1, 'px')}
        {range('detail', label, min, max, step)}
        {range('speed', 'Speed', 0.1, 3, 0.1, '×')}
        {range('light', 'Lighting', 0.2, 2, 0.05, '×')}
        <label className="rk-scene-check"><input type="checkbox" checked={settings.pointer} onChange={(e) => update({ pointer: e.target.checked })} /> Follow pointer</label>
      </div>
      {settings.zoom && <fieldset className="rk-scene-settings">
        <legend>Camera</legend>
        {range('zoom', 'Zoom', 60, 150, 1, '%')}
        {range('angle', 'Orbit', -180, 180, 1, '°')}
        {range('elevation', 'Elevation', -36, 36, 1, '°')}
      </fieldset>}
      <div className="rk-scene-quality">
        <label>Quality
          <select className="rk-ws-input" aria-label="Quality" value={settings.resolution} onChange={(e) => update({ resolution: Number(e.target.value) })}>
            {RESOLUTIONS.map(([name, ratio]) => <option key={name} value={ratio}>{name} · {ratio}×</option>)}
          </select>
        </label>
        <label>Frame limit
          <select className="rk-ws-input" aria-label="Frame limit" value={settings.fps} onChange={(e) => update({ fps: Number(e.target.value) })}>
            {FRAME_RATES.map((n) => <option key={n} value={n}>{n} fps</option>)}
          </select>
        </label>
      </div>
    </>
  );
}
