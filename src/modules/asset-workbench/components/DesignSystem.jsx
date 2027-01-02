import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadBlob, downloadTextFile } from '../../../core/download.js';
import { isBinaryExtension, MAX_FILE_BYTES, shouldIgnorePath } from '../../../core/ignoreRules.js';
import { PRESETS, STATES } from '../../../core/assets/components/catalog.js';
import { designFor, updateDesign } from '../../../core/assets/components/design.js';
import { FONTS, generateTokens } from '../../../core/assets/tokens/theme.js';
import { withTokens } from '../../../core/assets/tokens/bindings.js';
import { appearances, createSystem, importSystem, propName, sizes, systemJSON, systemName, textProps, validName, variantStyles } from '../../../core/assets/system/system.js';
import Preview from './Preview.jsx';
import './design-system.css';

function Options({ title, value, values, set }) {
  return <label>{title}<select aria-label={title} className="rk-ws-input" value={value} onChange={(e) => set(e.target.value)}>
    {values.map((name) => <option key={name}>{name}</option>)}
  </select></label>;
}

function ComponentSettings({ entry, patch, draft, edit }) {
  const [name, setName] = useState('');
  const { design, variants, hidden } = entry;
  const exists = variants.some((v) => v.name === name);
  function save() {
    const item = { name, size: entry.size, appearance: entry.appearance };
    patch({ variants: exists ? variants.map((v) => v.name === name ? item : v) : [...variants, item] });
    setName('');
  }
  return <>
    <h3>{systemName(design)}</h3>
    <div className="rk-ds-row">
      <Options title="Default size" value={entry.size} values={sizes} set={(size) => patch({ size })} />
      <Options title="Appearance" value={entry.appearance} values={appearances} set={(appearance) => patch({ appearance })} />
      <Options title="Initial state" value={entry.state} values={STATES} set={(state) => patch({ state })} />
    </div>
    <div className="rk-ds-row">
      <label>Variant name<input className="rk-ws-input" placeholder="checkout" value={name} maxLength={56} onChange={(e) => setName(e.target.value)} /></label>
      <button type="button" className="rk-dna-button" disabled={!validName(name) || name === 'default' || (!exists && variants.length >= 20)} onClick={save}>
        {exists ? 'Update variant' : 'Save variant'}
      </button>
    </div>
    <p>Save the size and appearance as a named prop. Use lowercase letters, digits and hyphens. Start with a letter.</p>
    {variants.map((v) => <div className="rk-ds-row" key={v.name}>
      <button type="button" className="rk-dna-button" onClick={() => { patch({ size: v.size, appearance: v.appearance }); setName(v.name); }}>{v.name} · {v.size} · {v.appearance}</button>
      <button type="button" className="rk-ws-icon-btn" aria-label={'Delete variant ' + v.name} onClick={() => patch({ variants: variants.filter((x) => x !== v) })}><X size={14} /></button>
    </div>)}
    <h3>Component props</h3>
    <p>Check a prop to let consumers change its value.</p>
    {textProps(design).map((key) => <div className="rk-ds-row" key={key}>
      <label><input type="checkbox" aria-label={'Expose ' + propName(key)} checked={!hidden.includes(key)}
        onChange={(e) => patch({ hidden: e.target.checked ? hidden.filter((k) => k !== key) : [...hidden, key] })} /> {propName(key)}</label>
      <input className="rk-ws-input" aria-label={'Default ' + propName(key)} maxLength={600} value={design.base[key]}
        onChange={(e) => patch({ design: updateDesign(design, 'default', { [key]: e.target.value }) })} />
    </div>)}
    <details>
      <summary>Exchange with Components</summary>
      <p>Replace this design with the current component draft, or replace the unsaved component draft with this design for advanced edits. Shared theme and variant settings stay here.</p>
      <div className="rk-ds-row">
        <button type="button" className="rk-dna-button" onClick={() => patch({ design: draft || designFor(PRESETS.find((p) => p.id === design.id)), hidden: [] })}>Use component draft</button>
        <button type="button" className="rk-dna-button" onClick={edit}>Replace draft &amp; edit</button>
      </div>
    </details>
  </>;
}

function SharedTheme({ system, update, current, mode }) {
  const theme = system.theme;
  const set = (patch) => update({ theme: { ...theme, ...patch } });
  return <details>
    <summary>Shared theme</summary>
    <div className="rk-ds-row">
      <label>Brand<input className="rk-ws-input" type="color" value={theme.brand} onChange={(e) => set({ brand: e.target.value })} /></label>
      <Options title="Font" value={theme.font} values={Object.keys(FONTS)} set={(font) => set({ font })} />
      <Options title="Mode" value={system.mode} values={['light', 'dark']} set={(next) => update({ mode: next })} />
    </div>
    {['size', 'space', 'radius'].map((key, i) => <label className="rk-ds-row" key={key}>
      {['Base font', 'Spacing unit', 'Radius'][i]} · {theme[key]}px
      <input type="range" min={[14, 2, 0][i]} max={[20, 7, 24][i]} value={theme[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
    </label>)}
    <p>All selected designs share tokens. Manual overrides take priority.</p>
    <button type="button" className="rk-dna-button" onClick={() => update({ theme: current, mode })}>Use current Tokens theme</button>
  </details>;
}
export default function DesignSystem({ initial, drafts, theme, mode, selected, finish }) {
  const ref = useRef(null), file = useRef(null);
  const [system, setSystem] = useState(() => initial || createSystem(theme, mode, drafts));
  const [picked, setPicked] = useState(selected), [search, setSearch] = useState('');
  const [notice, setNotice] = useState(''), [pending, setPending] = useState(null), [busy, setBusy] = useState(false);
  const [previous, setPrevious] = useState(null);
  const { entries } = system, count = entries.filter((item) => item.included).length;
  const entry = entries.find((item) => item.design.id === picked) || entries[0];
  const tokens = useMemo(() => generateTokens(system.theme), [system.theme]);
  const resolved = withTokens(entry.design, tokens, system.mode);
  const update = (patch) => { setNotice(''); setSystem({ ...system, ...patch }); };
  const patch = (values, target = entry) => update({ entries: entries.map((item) => item === target ? { ...item, ...values } : item) });
  const toggleAll = (included) => update({ entries: entries.map((item) => ({ ...item, included })) });
  useEffect(() => { ref.current.showModal(); }, []);
  function replace(next) {
    setPrevious(system);
    setSystem(next);
    setPicked(next.entries[0].design.id);
    setSearch(''); setPending(null); setNotice('');
  }
  async function load(event) {
    const source = event.target.files[0];
    event.target.value = '';
    if (!source) return;
    setPending(null); setNotice('');
    if (source.size > MAX_FILE_BYTES || shouldIgnorePath(source.name) || isBinaryExtension(source.name)) {
      setNotice('Use a design-system.json file up to 500 KB.'); return;
    }
    setBusy(true);
    try {
      const result = importSystem(await source.text());
      if (result.error) setNotice(result.error);
      else setPending(result.system);
    } catch { setNotice('Could not read this file.'); }
    finally { setBusy(false); }
  }
  async function save(bundle) {
    setBusy(true);
    try {
      const text = systemJSON(system);
      if (!bundle) downloadTextFile('design-system.json', text, 'application/json');
      else {
        const [{ default: JSZip }, { systemFiles }] = await Promise.all([import('jszip'), import('../../../core/assets/system/package.js')]);
        const zip = new JSZip();
        for (const [path, content] of Object.entries(systemFiles(system))) zip.file(path, content);
        downloadBlob(system.name + '.zip', await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
      }
      setNotice('Exported ' + count + ' components.');
    } catch (e) { setNotice(e.message || 'Could not export the design system.'); }
    finally { setBusy(false); }
  }
  const matches = entries.filter((item) => item.design.id.replaceAll('-', ' ').includes(search.trim().toLowerCase()) ||
    systemName(item.design).toLowerCase().includes(search.trim().toLowerCase()));
  return <dialog className="rk-source-dialog rk-system" aria-label="Design system" ref={ref} onClose={() => finish(system)}>
    <header>
      <h2>Design system</h2>
      <input type="file" ref={file} hidden aria-label="Editable system file" accept=".json" onChange={load} />
      <button type="button" className="rk-dna-button" disabled={busy} onClick={() => file.current.click()}>Import JSON</button>
      <button type="button" className="rk-dna-button" disabled={busy} onClick={() => replace(createSystem(theme, mode, drafts))}>Start from Components</button>
      {previous && <button type="button" className="rk-dna-button" onClick={() => { replace(previous); setPrevious(null); }}>Restore previous system</button>}
      <button type="button" className="rk-ws-icon-btn" aria-label="Close design system" onClick={() => ref.current.close()}><X size={16} /></button>
    </header>
    {pending && <div className="rk-ds-row">
      <b>{pending.name} · {pending.entries.length} components</b>
      <button type="button" className="rk-dna-button" onClick={() => replace(pending)}>Load into generator</button>
      <button type="button" className="rk-dna-button" onClick={() => setPending(null)}>Cancel import</button>
    </div>}
    <div className="rk-ds-body">
      <section className="rk-ds-picker" aria-label="System components">
        <strong>{count} of {entries.length} selected</strong>
        <div className="rk-ds-row"><button type="button" className="rk-dna-button" onClick={() => toggleAll(true)}>Select all</button>
          <button type="button" className="rk-dna-button" onClick={() => toggleAll(false)}>Clear selection</button></div>
        <input type="search" className="rk-ws-input" placeholder="Find a component" aria-label="Find system component" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="rk-ds-list">{matches.map((item) => {
          const name = systemName(item.design);
          return <div key={item.design.id}>
            <input type="checkbox" checked={item.included} aria-label={'Include ' + name} onChange={() => patch({ included: !item.included }, item)} />
            <button type="button" aria-pressed={item === entry} onClick={() => setPicked(item.design.id)}>{name}</button>
          </div>;
        })}{!matches.length && <p>No matching components.</p>}</div>
      </section>
      <section className="rk-ds-middle">
        <div className="rk-ds-preview" style={{ background: tokens[system.mode].color.page }}>
          <style>{variantStyles('rk-ds-sample', tokens)}</style>
          <div className="rk-ds-sample" data-size={entry.size} data-appearance={entry.appearance}>
            <Preview key={entry.design.id + entry.state} design={resolved} state={entry.state} scopePrefix="rk-ds-item-"
              onAction={() => setNotice(systemName(entry.design) + ' action fired.')} />
          </div>
        </div>
        <SharedTheme system={system} update={update} current={theme} mode={mode} />
        <p>This generator starts with your component drafts. Its edits stay in this tab. Save JSON to continue on another device.</p>
      </section>
      <section className="rk-ds-settings">
        <ComponentSettings key={entry.design.id} entry={entry} patch={patch} draft={drafts[entry.design.id]} edit={() => finish(system, entry)} />
      </section>
    </div>
    <footer>
      <label>Package name<input className="rk-ws-input" maxLength={56} value={system.name} onChange={(e) => update({ name: e.target.value })} /></label>
      <button type="button" className="rk-dna-button" disabled={busy || !count || !validName(system.name)} onClick={() => save(false)}>Save editable JSON</button>
      <button type="button" className="rk-cta rk-ws-btn" disabled={busy || !count || !validName(system.name)} onClick={() => save(true)}>Export system ZIP</button>
    </footer>
    {!validName(system.name) && <p role="alert">Start with a lowercase letter. Use lowercase letters, digits and hyphens.</p>}
    <p role="status">{notice || 'ZIP includes React TSX, shared tokens, light and dark themes, Storybook, usage docs, Chrome tests and editable JSON.'}</p>
  </dialog>;
}
