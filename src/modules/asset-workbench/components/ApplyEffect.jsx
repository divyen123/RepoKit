import { ArrowRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PRESETS, STATES, TYPES, title } from '../../../core/assets/components/catalog.js';
import { designFor, settings, updateDesign } from '../../../core/assets/components/design.js';
import { SURFACES } from '../../../core/assets/surfaces.js';
import Preview from './Preview.jsx';

export default function ApplyEffect({ effect, selected, drafts, state, cancel, save, resolve }) {
  const dialog = useRef(null);
  const [preset, setPreset] = useState(selected), [target, setTarget] = useState(state);
  const source = drafts[preset.id] || designFor(preset);
  const key = effect.kind + 'Effect', name = effect.kind === 'motion' ? 'Motion' : SURFACES[effect.kind];
  const [match, setMatch] = useState(null);
  const fill = effect.kind === 'background' || effect.kind === 'glass';
  const current = settings(source, target), existing = current[key];
  const next = updateDesign(source, target, { [key]: effect.value, ...(match != null && { matchText: match }) });
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={`Apply ${name}`} className="rk-cb-dialog rk-cb-apply" onCancel={cancel}>
      <header>
        <h2>Apply {name}</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={cancel}><X /></button>
      </header>
      <label className="rk-cb-field">
        <span>Component</span>
        <select className="rk-ws-input" aria-label="Component" value={preset.id} onChange={(e) => setPreset(PRESETS.find((p) => p.id === e.target.value))}>
          {Object.entries(TYPES).map(([type, group]) => (
            <optgroup key={type} label={group}>
              {PRESETS.filter((p) => p.type === type).map((p) => <option key={p.id} value={p.id}>{group} · {p.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="rk-cb-field">
        <span>Apply to state</span>
        <select className="rk-ws-input" aria-label="Apply to state" value={target} onChange={(e) => setTarget(e.target.value)}>
          {STATES.map((id) => <option key={id} value={id}>{title(id)}</option>)}
        </select>
      </label>
      <div className="rk-cb-try" inert aria-hidden="true">
        <Preview key={preset.id + target} design={resolve(next)} state={target} running={false} scopePrefix="kit-try-" />
      </div>
      {fill && <label className="rk-cb-check"><input type="checkbox" checked={match ?? current.matchText !== false}
        onChange={(e) => setMatch(e.target.checked)} /> Adjust text contrast for this fill</label>}
      {effect.kind === 'motion' && <p>Try the {effect.value.label} animation in the interactive preview after applying.</p>}
      <p>{existing ? `This replaces the current ${name.toLowerCase()} effect. ` : ''}
        {target === 'default' ? 'Other states inherit this effect unless you override it.' : `Only ${title(target)} will change.`}</p>
      <footer>
        <button type="button" className="rk-dna-button" onClick={cancel}>Cancel</button>
        <button type="button" className="rk-cta rk-ws-btn" onClick={() => save(preset, target, next)}>
          Apply &amp; open <ArrowRight aria-hidden="true" />
        </button>
      </footer>
    </dialog>
  );
}
