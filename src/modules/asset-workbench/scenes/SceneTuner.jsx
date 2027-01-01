import { Archive, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SCENES } from '../../../core/assets/scenes/catalog.js';
import { sceneCode, sceneFiles } from '../../../core/assets/scenes/export.js';
import { downloadBlob } from '../../../core/download.js';
import player from '../../../page/scenePlayer.js?raw';
import frame from '../../../page/sceneFrame.js?raw';
import css from './frame.css?raw';
import { Code } from '../TunerControls.jsx';
import ScenePreview from './ScenePreview.jsx';
import SceneSettings from './SceneSettings.jsx';
import './scenes.css';

const sources = import.meta.glob('../../../shaders/scenes/*.js', { eager: true, query: '?raw', import: 'default' });

function SceneExport({ settings }) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const code = useMemo(() => sceneCode(settings, {
    shader: sources[`../../../shaders/scenes/${settings.id}.js`], frame, player, css,
  }), [settings]);
  async function starter() {
    setBusy(true);
    setFailed(false);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      for (const [file, text] of Object.entries(sceneFiles(settings, code))) zip.file(file, text);
      downloadBlob(`scene-${settings.id}.zip`, await zip.generateAsync({ type: 'blob' }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rk-scene-export">
      <Code list={code} id={`scene-${settings.id}`} />
      <p>Requires <code>three</code>. The ZIP includes both versions and a Vite example. Run <code>npm install</code> and <code>npm run dev</code> to try it.</p>
      <button type="button" className="rk-dna-button" disabled={busy} onClick={starter}>
        <Archive aria-hidden="true" /> {busy ? 'Preparing…' : 'Download starter ZIP'}
      </button>
      {failed && <p role="alert">Could not create the ZIP. You can export individual files above.</p>}
    </section>
  );
}

export default function SceneTuner({ active, scenes, change, children }) {
  const { drafts, id = SCENES[0].id } = scenes;
  const preset = SCENES.find((item) => item.id === id);
  const settings = drafts[id] || preset.initial;
  function update(patch) {
    change({ id, drafts: { ...drafts, [id]: { ...settings, ...patch } } });
  }
  return (
    <>
      <style>{css}</style>
      {active ? <ScenePreview settings={settings} /> : <div />}
      <aside className="rk-scene-options" aria-label="Interactive scene settings">
        <div className="rk-scene-bar">
          {children}
          <button type="button" className="rk-ws-ghost-btn" onClick={() => update(preset.initial)}><RotateCcw /> Reset</button>
        </div>
        <fieldset>
          <legend>Interactive shaders &amp; 3D</legend>
          <div className="rk-scene-grid">
            {SCENES.map((item) => {
              const { base, tint, highlight } = drafts[item.id] || item.initial;
              return <button type="button" className="rk-dna-button" key={item.id} aria-pressed={item.id === id}
                onClick={() => change({ id: item.id, drafts })}>
                <i data-art={item.id} aria-hidden="true" style={{ '--a': base, '--b': tint, '--c': highlight }} />
                {item.label}
              </button>;
            })}
          </div>
        </fieldset>
        <SceneSettings preset={preset} settings={settings} update={update} />
        <SceneExport settings={settings} />
      </aside>
    </>
  );
}
