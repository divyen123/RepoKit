import { RefreshCw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KINDS } from '../../core/page/devices.js';
import { compareRenderings, readRendering, renderingNotes } from '../../core/page/rendering.js';
import { measureRendering } from '../../page/rendering.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';
import { usePreviewSize } from '../../hooks/usePreviewSize.js';
import AppBar from './AppBar.jsx';
import AppFrame from './AppFrame.jsx';
import HelperDialog from './HelperDialog.jsx';
import './rendering.css';

function Summary({ preview, live, notes, screen }) {
  const frame = screen.doc?.defaultView?.frameElement;
  const scale = frame?.offsetWidth && frame.getBoundingClientRect().width / frame.offsetWidth;
  const rows = [
    ['Viewport', (d) => d.width + ' × ' + d.height],
    ['Available width', (d) => d.available + 'px'],
    ['Page size', (d) => d.pageWidth + ' × ' + d.pageHeight],
    ['Style sheets', (d) => d.styles - d.failedStyles + ' / ' + d.styles],
    ['Images loaded', (d) => d.images - d.failedImages - d.pendingImages + ' / ' + d.images],
    ['Font faces', (d) => d.fonts + ' declared · ' + d.failedFonts + ' failed'],
    ['Visible form controls', (d) => d.controls],
    ['Layout findings', (d) => Object.values(d.findings).reduce((total, amount) => total + amount, 0)],
    ...KINDS.filter(([kind]) => preview.findings[kind] || live?.findings[kind])
      .map(([kind, label]) => [label, (d) => d.findings[kind]]),
  ];
  const differences = compareRenderings(preview, live);
  const liveNotes = live && renderingNotes(live, {}, preview.width, preview.height);
  return <section>
    <h3>Rendering confidence · {notes.length ? 'Partial' : 'Preview checked'}</h3>
    <p>Requested {screen.width}px wide{scale ? ' · Displayed at ' + Math.round(100 * scale) + '%' : ''}. Measurements use CSS pixels.</p>
    {notes.length ? <ul className="rk-render-notes">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
      : <p>No loading or viewport problems detected in this copy.</p>}
    <table>
      <thead><tr><th>Check</th><th>Preview</th>{live && <th>Running app</th>}</tr></thead>
      <tbody>{rows.map(([label, read]) => <tr key={label}><th scope="row">{label}</th><td>{read(preview)}</td>
        {live && <td data-changed={read(live) !== read(preview) || undefined}>{read(live)}</td>}</tr>)}</tbody>
    </table>
    <p>Each column counts findings at its current scroll position, excluding touch size and scroll tests. Copies may include styles to freeze animations.</p>
    {live && <>
      <h3>Running app · {liveNotes.length ? 'Partial' : 'Measured'}</h3>
      {!!liveNotes.length && <ul className="rk-render-notes">{liveNotes.map((note) => <li key={note}>{note}</li>)}</ul>}
      {differences ? <>
        <h3>Position and size differences · {differences.length}</h3>
        <p>First 80 visible landmarks and controls, matched by tag and order. Changes over 1px are listed from preview to running app. Reordered content can affect matching.</p>
        {!!differences.length && <ul className="rk-render-differences">{differences.map(({ target, text }) =>
          <li key={target}><b>{target}</b> · {text}</li>)}</ul>}
      </> : <p>Match the viewport sizes to compare positions.</p>}
    </>}
  </section>;
}

function RunningPage({ app, address, round, preview, help }) {
  const host = useRef(null), size = usePreviewSize(host);
  const factor = size ? Math.min(1, size.width / preview.width, size.height / preview.height) : 1;
  return <section>
    <h3>Interact with the running app</h3>
    <p>Checks update after interaction, layout changes and asset loads. Actions here affect your running app.</p>
    <div className="rk-render-live" ref={host}>
      <AppFrame app={app} address={address} round={round} active onHelper={help}
        style={{ width: preview.width, height: preview.height, transformOrigin: 'top left', transform: `scale(${factor})` }} />
    </div>
  </section>;
}

export default function RenderingDialog({ page, screens, note, close }) {
  const ref = useRef(null);
  const [selected, setSelected] = useState(0), [help, setHelp] = useState(false);
  const [address, setAddress] = useState(null), [round, setRound] = useState(0);
  const [result, setResult] = useState(null), [status, setStatus] = useState('');
  const [checks, setChecks] = useState(0);
  const screen = screens[selected] || screens[0];
  const { doc, data } = screen;
  const preview = useMemo(() => doc?.defaultView && doc.body && data ? measureRendering(doc.defaultView, true) : null, [doc, data]);
  function waitForHelper() {
    setResult(null);
    setStatus('Waiting for the helper…');
  }
  const app = useLiveApp({ address, onFrameLoad: waitForHelper, onMessage(message, index, post) {
    if (message.type === 'here') {
      setResult(null);
      setStatus(message.canVerifyRendering ? 'Measuring the running app…' : 'Update the RepoKit helper to compare this app.');
      if (message.canVerifyRendering) post({ type: 'verifyRendering' }, index);
    }
    if (message.type === 'rendering') {
      const report = readRendering(message.data);
      setStatus(report ? '' : 'Incomplete measurement. Update the helper and try again.');
      setResult((last) => report ? { data: report, count: (last?.count || 0) + 1 } : null);
    }
  } });
  useEffect(() => { ref.current.showModal(); }, []);
  function connect(next) {
    setAddress(next); setRound((n) => n + 1);
    waitForHelper();
  }
  function recheck() {
    screen.recheck();
    setChecks((n) => n + 1);
    if (address) app.post({ type: 'verifyRendering' });
  }
  const notes = renderingNotes(preview, page, screen.width, screen.height);
  return <>
    <dialog className="rk-source-dialog rk-render" aria-label="Rendering verification" ref={ref} onClose={close}>
      <header>
        <h2>Rendering verification</h2>
        {screens.length > 1 && <select aria-label="Preview screen" className="rk-ws-input" value={selected}
          onChange={(e) => { setSelected(Number(e.target.value)); setResult(null); setChecks(0); }}>
          {screens.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
        </select>}
        <button className="rk-dna-button" type="button" onClick={recheck} disabled={!preview}><RefreshCw /> Recheck</button>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close rendering verification" onClick={() => ref.current.close()}><X /></button>
      </header>
      {note && <p>{note}</p>}
      {checks > 0 && <p role="status">Preview rechecked · {checks}</p>}
      <p>Compare with a running app at the same viewport. Enter the development address and open it with the RepoKit helper installed.</p>
      <AppBar address={address} onAddress={connect} onHelper={() => setHelp(true)} backLabel="Disconnect" />
      {address && <p role="status">{result ? 'Live measurement · ' + result.count : app.step === 'silent' ? 'No helper response.'
        : app.step === 'blocked' ? 'Access blocked.' : status || 'Measuring the running app…'}</p>}
      {preview ? <div className="rk-render-review" data-live={!!address}>
        <Summary preview={preview} live={result?.data} notes={notes} screen={screen} />
        {address && <RunningPage app={app} address={address} round={round} preview={preview} help={() => setHelp(true)} />}
      </div> : <p role="status">Waiting for the preview to load…</p>}
    </dialog>
    {help && <HelperDialog onClose={() => setHelp(false)} />}
  </>;
}
