import { ArrowRight, Link2, Unlink2 } from 'lucide-react';
import { useState } from 'react';
import { PRESETS, title, TYPES } from '../../../core/assets/components/catalog.js';
import { withTokens } from '../../../core/assets/tokens/bindings.js';
import { SCALE } from '../../../core/assets/tokens/theme.js';
import { copyToClipboard } from '../../../core/download.js';
import Preview from '../components/Preview.jsx';
import TokenEditor from './TokenEditor.jsx';
import ThemePreview from './ThemePreview.jsx';
import './tokens.css';

function ComponentSample({ source, select, links, link, open, mode, tokens }) {
  const count = Object.values(links).filter(Boolean).length;
  const current = links[source.id], active = current === mode;
  const preview = withTokens(source, tokens, mode);
  return (
    <section className="rk-tk-component" aria-label="Preview with tokens">
      <div className="rk-tk-row">
        <h3>Try on a component</h3>
        <select className="rk-ws-input" aria-label="Preview component" value={source.id}
          onChange={(event) => select(PRESETS.find((item) => item.id === event.target.value))}>
          {Object.entries(TYPES).map(([id, label]) => (
            <optgroup key={id} label={label}>
              {PRESETS.filter((item) => item.type === id).map((item) => <option key={item.id} value={item.id}>{label} · {item.name}</option>)}
            </optgroup>
          ))}
        </select>
        <button type="button" className={active ? 'rk-dna-button' : 'rk-cta rk-ws-btn'} onClick={() => link(active ? null : mode)}>
          {active ? <><Unlink2 /> Unlink component</> : <><Link2 /> Link to {title(mode)}</>}
        </button>
      </div>
      <div className="rk-tk-sample" style={{ background: tokens[mode].color.page }} inert aria-hidden="true">
        <Preview key={source.id} design={preview} scopePrefix="kit-tokens-" state={source.type === 'tooltip' ? 'hover' : 'default'} running={false} />
      </div>
      <div className="rk-tk-row">
        <div>
          <b>{current ? `Linked to ${title(current)}` : 'Preview only'} · Showing {title(mode)}</b>
          <p>Manual edits, effects and custom states take priority.</p>
        </div>
        <button type="button" className="rk-dna-button" onClick={open}>Open in Components <ArrowRight /></button>
      </div>
      <div className="rk-tk-row">
        <p>{count} of {PRESETS.length} linked</p>
        {count > 0 && <button type="button" className="rk-ws-ghost-btn" onClick={() => link(null, true)}>Unlink all</button>}
        <button type="button" className="rk-dna-button" onClick={() => link(mode, true)}>Link all {PRESETS.length} to {title(mode)}</button>
      </div>
    </section>
  );
}

function TokenValues({ tokens, scales, mode }) {
  const [message, setMessage] = useState('');
  function copy(name) {
    const value = `var(--${tokens.prefix}-${name})`;
    return async () => {
      const result = await copyToClipboard(value);
      setMessage(result.ok ? 'Copied ' + value : value);
    };
  }
  const groups = { text: 'Type', space: 'Space', radius: 'Radius', shadow: 'Shadow', duration: 'Duration' };
  return (
    <section className="rk-tk-values" aria-label="Token values">
      <div className="rk-tk-row">
        <h3>{scales ? 'Scales' : 'Brand palette'}</h3>
        <small role="status">{message || 'Select a value to copy its CSS variable'}</small>
      </div>
      {scales ? <div className="rk-tk-scale">
        <span />
        {SCALE.map((step) => <b key={step}>{step}</b>)}
        {Object.entries(groups).map(([key, label]) => {
          const group = tokens.common[key] || tokens[mode][key];
          return <div key={key}>
            <span>{label}</span>
            {SCALE.map((step) => <button key={step} type="button" aria-label={`Copy ${key} ${step}`} title={group[step]} onClick={copy(key + '-' + step)}>
              {key === 'shadow' ? <i style={{ boxShadow: group[step] }} /> : group[step]}
            </button>)}
          </div>;
        })}
      </div> : <div className="rk-tk-ramp">
        {Object.entries(tokens.common.brand).map(([shade, colour]) => (
          <button type="button" key={shade} aria-label={`Copy brand ${shade}`} title={colour} onClick={copy('brand-' + shade)}>
            <i style={{ backgroundColor: colour }} /><span>{shade}</span>
          </button>
        ))}
      </div>}
    </section>
  );
}

export default function TokenStudio({ theme, setTheme, tokens, mode, setMode, ...controls }) {
  const [scales, setScales] = useState(false);
  return (
    <div className="rk-tk">
      <div className="rk-tk-preview rk-scroll">
        <div>
          <ThemePreview tokens={tokens} mode={mode} setMode={(id) => { setMode(id); setScales(false); }} />
          <TokenValues key={tokens.prefix + scales} tokens={tokens} mode={mode} scales={scales} />
          <ComponentSample {...controls} mode={mode} tokens={tokens} />
        </div>
      </div>
      <TokenEditor theme={theme} setTheme={setTheme} mode={mode} setMode={setMode} tokens={tokens} scales={scales} setScales={setScales} />
    </div>
  );
}
