import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { comparePixels } from '../../core/page/visualDiff.js';
import { downloadBlob, downloadTextFile } from '../../core/download.js';
import { pngBlob, snapshot } from '../../page/visual.js';
import ComparisonView from './ComparisonView.jsx';
import './visual-regression.css';

function Slot({ label, image, busy, ready, capture, save }) {
  const input = useRef(null);
  return <section>
    <strong>{label} · {image ? image.width + ' × ' + image.height : 'No capture'}</strong>
    <div className="rk-visual-tools">
      <button type="button" className="rk-dna-button" disabled={busy || !ready} onClick={() => capture()}>Capture {label.toLowerCase()}</button>
      <button type="button" className="rk-dna-button" disabled={busy} aria-label={'Import ' + label.toLowerCase() + ' PNG'} onClick={() => input.current.click()}>Import PNG</button>
      <input hidden ref={input} type="file" accept="image/png" aria-label={label + ' PNG file'} onChange={(e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) capture(file);
      }} />
      {image && <button type="button" className="rk-dna-button" disabled={busy} onClick={() => save(image, label)}>Save {label.toLowerCase()} PNG</button>}
    </div>
  </section>;
}

function Areas({ ignore, update, width, height }) {
  function add(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const rect = Object.fromEntries([...data].map(([key, value]) => [key, Number(value)]));
    update([...ignore, { ...rect, width: Math.min(width - rect.x, rect.width), height: Math.min(height - rect.y, rect.height) }]);
  }
  return <div>
    {ignore.map(({ x, y, width, height }, i) => <div className="rk-visual-tools" key={i}>
      <span>Ignored area {i + 1} · {width} × {height} at ({x}, {y})</span>
      <button type="button" className="rk-dna-button" aria-label={'Remove ignored area ' + (i + 1)} onClick={() => update(ignore.filter((_, n) => i !== n))}>Remove</button>
    </div>)}
    <details>
      <summary>Ignore by coordinates</summary>
      <form className="rk-visual-tools" onSubmit={add}>
        {['x', 'y', 'width', 'height'].map((key, i) => <label key={key}>{key}
          <input className="rk-ws-input" name={key} type="number" required min={i < 2 ? 0 : 1}
            max={(i % 2 ? height : width) - (i < 2 ? 1 : 0)} defaultValue={i < 2 ? 0 : 1} />
        </label>)}
        <button type="submit" className="rk-dna-button">Ignore rectangle</button>
      </form>
    </details>
  </div>;
}

export default function VisualRegression({ doc }) {
  const dialog = useRef(null);
  const [before, setBefore] = useState(null), [after, setAfter] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [ignore, setIgnore] = useState([]), [threshold, setThreshold] = useState('8'), [budget, setBudget] = useState('0');
  const result = useMemo(() => before && after && comparePixels(before, after, {
    ignore, threshold: threshold === '' ? NaN : Number(threshold), budget: budget === '' ? NaN : Number(budget),
  }), [before, after, ignore, threshold, budget]);
  const report = result?.report;
  async function capture(isBaseline, file) {
    setBusy(true);
    setError('');
    try {
      const image = await snapshot(doc, file);
      if (isBaseline) { setBefore(image); setIgnore([]); }
      else setAfter(image);
    } catch (err) {
      setError(err.name === 'Error' ? err.message : 'Could not read this image. Try a local PNG.');
    } finally { setBusy(false); }
  }
  async function save(image, label) {
    try { downloadBlob(label.toLowerCase() + '.png', await pngBlob(image.canvas)); }
    catch { setError('This image could not be exported.'); }
  }
  function clear() {
    setBefore(null);
    setAfter(null);
    setError('');
    setIgnore([]);
  }
  return <>
    <button type="button" className="rk-dna-button" onClick={() => dialog.current.showModal()}>Visual regression</button>
    <dialog ref={dialog} className="rk-source-dialog rk-visual" aria-label="Visual regression">
      <header><h2>Visual regression</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close visual regression" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      <p>Capture the preview, close this window to edit the page, then capture the current view at the same size and scroll position. Or import PNGs up to 12 MB and 6 megapixels. Images stay in this tab.</p>
      <div className="rk-visual-pair">
        <Slot label="Baseline" image={before} busy={busy} ready={!!doc} capture={(file) => capture(true, file)} save={save} />
        <Slot label="Current" image={after} busy={busy} ready={!!doc} capture={(file) => capture(false, file)} save={save} />
      </div>
      {busy && <p role="status">Reading image…</p>}
      {error && <p role="alert">{error}</p>}
      {before && after && <>
        <div className="rk-visual-tools">
          <label>Channel tolerance<input type="number" className="rk-ws-input" min={0} max={255} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
          <label>Allowed change (%)<input type="number" className="rk-ws-input" min={0} max={100} step="any" value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
          {report && <button type="button" className="rk-dna-button" disabled={busy} onClick={() => downloadTextFile('visual-regression.json', JSON.stringify(report, null, 2), 'application/json')}>Export report</button>}
        </div>
        <p>A pixel changes if any RGBA channel differs by more than the tolerance (0–255). Extra pixels from resizing count as changes.</p>
        {result.error && <p role="alert">{result.error}</p>}
        {report && <strong role="status" data-pass={report.passed}>
          {report.passed ? 'Pass' : 'Review'} · {report.changed} changed pixels ({report.changed && report.percent < 0.001 ? '<0.001' : report.percent.toFixed(3)}%) · {report.regions.length} regions · {report.ignored} ignored pixels
        </strong>}
      </>}
      {(before || after) && !result?.error && <ComparisonView before={before} after={after} result={result} ignore={ignore} onIgnore={setIgnore} />}
      {before && after && <Areas ignore={ignore} update={setIgnore} width={Math.max(before.width, after.width)} height={Math.max(before.height, after.height)} />}
      {report?.regions.length > 0 && <details><summary>Largest changed regions</summary>
        {report.regions.slice(0, 12).map((r, i) => <p key={i}>{r.width} × {r.height} at ({r.x}, {r.y}) · {r.pixels} changed pixels</p>)}
      </details>}
      {(before || after) && <footer><p>Replacing the baseline clears ignored areas. Saved PNGs include all visible content. The report contains only measurements.</p>
        <button type="button" className="rk-dna-button" disabled={busy} onClick={clear}>Clear images</button></footer>}
    </dialog>
  </>;
}
