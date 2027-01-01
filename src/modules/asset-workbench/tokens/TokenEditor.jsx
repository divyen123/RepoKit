import { Moon, RotateCcw, Sun, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { FONTS, MODES, ROLES, THEMES } from '../../../core/assets/tokens/theme.js';
import { title } from '../../../core/assets/components/catalog.js';
import { Colour } from '../components/Properties.jsx';
import ProjectStyles from '../workflow/ProjectStyles.jsx';

const sliders = [
  ['size', 'Base size', 14, 20, 1, 'px'], ['ratio', 'Type ratio', 1.12, 1.4, 0.01, '×'],
  ['space', 'Spacing unit', 2, 7, 1, 'px'], ['radius', 'Corner radius', 0, 24, 1, 'px'],
  ['depth', 'Shadow depth', 0, 18, 1, 'px'], ['duration', 'Duration', 100, 600, 50, 'ms'],
];

function ThemeColours({ theme, update, mode, setMode, tokens }) {
  function change(role, value) {
    const edits = { ...theme[mode] };
    if (value) edits[role] = value;
    else delete edits[role];
    update({ [mode]: edits });
  }
  return (
    <section>
      <div className="rk-tk-row">
        <h4>Theme colours</h4>
        <div className="rk-dna-segment" role="group" aria-label="Edit theme">
          {MODES.map((id) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>
            {id === 'light' ? <Sun /> : <Moon />} {title(id)}
          </button>)}
        </div>
      </div>
      <div className="rk-tk-colours" key={mode}>
        {Object.entries(ROLES).map(([id, label]) => (
          <div key={id}>
            <Colour label={label} value={tokens[mode].color[id]} edit={(hex) => change(id, hex)} />
            {theme[mode][id] && <button type="button" title="Use generated colour" aria-label={`Restore ${label}`} onClick={() => change(id)}>
              <Undo2 aria-hidden="true" />
            </button>}
          </div>
        ))}
      </div>
      <p>Custom colours stay fixed when you change the brand colour. Use the undo arrow to generate them again.</p>
    </section>
  );
}

function Scales({ theme, update }) {
  return (
    <section>
      <h4>Shared scales</h4>
      <label className="rk-cb-field">Font family
        <select className="rk-ws-input" aria-label="Font family" value={theme.font} onChange={(e) => update({ font: e.target.value })}>
          {Object.keys(FONTS).map((font) => <option key={font}>{font}</option>)}
        </select>
      </label>
      {sliders.map(([id, label, min, max, step, unit]) => (
        <label key={id} className="rk-tk-slider">
          <span>{label}</span>
          <input aria-label={label} type="range" min={min} max={max} step={step} value={theme[id]}
            onChange={(event) => update({ [id]: Number(event.target.value) })} />
          <output>{theme[id]}{unit}</output>
        </label>
      ))}
      <p>These values generate five sizes from xs to xl. Light and dark themes share the same measurements.</p>
    </section>
  );
}

export default function TokenEditor({ theme, setTheme, mode, setMode, tokens, scales, setScales }) {
  const [undo, setUndo] = useState(null);
  const update = (patch) => setTheme({ ...theme, ...patch });
  function choose(item) {
    setUndo(theme);
    setTheme({ ...item, prefix: theme.prefix });
  }
  return (
    <aside className="rk-tk-editor rk-scroll" aria-label="Token settings">
      <section>
        <div className="rk-tk-row">
          <h3>Design tokens</h3>
          {undo && <button type="button" className="rk-ws-ghost-btn" onClick={() => { setTheme(undo); setUndo(null); }}><Undo2 /> Undo preset</button>}
          <button type="button" className="rk-ws-ghost-btn" onClick={() => choose(THEMES.find((t) => t.name === theme.name))}>
            <RotateCcw /> Reset
          </button>
        </div>
        <fieldset>
          <legend>Start from</legend>
          <div className="rk-tk-presets">
            {THEMES.map((item) => <button className="rk-dna-button" key={item.name} type="button" aria-pressed={item.name === theme.name} onClick={() => choose(item)}>
              <i style={{ background: item.brand }} />{item.name}
            </button>)}
          </div>
        </fieldset>
        <div className="rk-tk-colours">
          <Colour label="Brand colour" value={theme.brand} edit={(brand) => update({ brand })} />
          <label className="rk-cb-field"><span>Token prefix</span>
            <input type="text" aria-label="Token prefix" className="rk-ws-input" spellCheck={false} maxLength={28} value={theme.prefix}
              onChange={(e) => update({ prefix: e.target.value })} onBlur={() => update({ prefix: tokens.prefix })} />
          </label>
        </div>
        <ProjectStyles theme={theme} change={setTheme} />
        <div className="rk-dna-segment" role="group" aria-label="Token groups">
          <button type="button" aria-pressed={!scales} onClick={() => setScales(false)}>Colours</button>
          <button type="button" aria-pressed={scales} onClick={() => setScales(true)}>Type, spacing &amp; effects</button>
        </div>
      </section>
      {scales ? <Scales theme={theme} update={update} />
        : <ThemeColours theme={theme} update={update} mode={mode} setMode={setMode} tokens={tokens} />}
    </aside>
  );
}
