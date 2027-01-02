import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { readShifts, shiftTimeline } from '../../core/page/layoutShifts.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';
import AppBar from '../frontend/AppBar.jsx';
import AppFrame from '../frontend/AppFrame.jsx';
import HelperDialog from '../frontend/HelperDialog.jsx';

const example = (helper) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#f7f5ef;color:#192f2c;font:16px system-ui}main{max-width:450px;margin:5% auto;padding:18px}
section{background:#fff;padding:18px;border:1px solid #dadcd4;border-radius:12px}aside{background:#cbe9dd;line-height:24px;padding:18px;height:48px;border-radius:8px}
button{background:#204e43;color:white;border:0;padding:14px 24px;border-radius:8px;font:inherit}h1{font:32px Georgia}p{margin:18px 0}
</style>${helper}<main>Harbor House<h1>Review your stay</h1><section><b>Garden suite</b><div id="offer"></div><p>Two nights · €248</p><button>Book now</button></section></main>
<script>setTimeout(()=>{document.querySelector("#offer").innerHTML="<aside>Breakfast included<br>Served daily on the terrace</aside>"},750)</script>`;

function ShiftMap({ entry }) {
  if (!entry) return null;
  return <svg aria-label="Recorded movement" role="img" viewBox={`0 0 ${entry.width} ${entry.height}`} preserveAspectRatio="none">
    {entry.parts.map((part, i) => <g key={i}>
      <rect {...part.before} fill="#f59e0b22" stroke="#d97706" strokeDasharray="6 3" />
      <rect {...part.after} fill="#4f46e522" stroke="#6366f1" />
    </g>)}
  </svg>;
}

function LiveShifts({ onClose }) {
  const [address, setAddress] = useState(null), [round, setRound] = useState(0), [help, setHelp] = useState(false);
  const [entries, setEntries] = useState([]), [choice, setChoice] = useState(null);
  const [status, setStatus] = useState('Connecting…'), [hide, setHide] = useState(false), [overlay, setOverlay] = useState(true);
  const app = useLiveApp({ address, onMessage(message, index, post) {
    if (message.type === 'here') {
      setEntries([]); setChoice(null);
      setStatus(message.canShifts === undefined ? 'Update the RepoKit helper to inspect shifts.' :
        message.canShifts ? 'Watching for movement…' : 'This browser does not report layout shifts. Try Chrome.');
      if (message.canShifts) post({ type: 'observeShifts' }, index);
    }
    if (message.type === 'shifts' && Array.isArray(message.entries)) setEntries(readShifts(message.entries));
  } });
  function restart(url) {
    setEntries([]); setChoice(null); setStatus('Connecting…'); setAddress(url); setRound(round + 1);
  }
  const rows = shiftTimeline(entries, hide), selected = rows.find((s) => s.at === choice) || rows.at(-1);
  const seconds = (ms) => (ms / 1000).toFixed(2) + ' s';
  return <>
    <header><h2>Layout shifts</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close layout shifts" onClick={onClose}><X size={16} /></button></header>
    <AppBar address={address} onAddress={restart} onHelper={() => setHelp(true)}>
      <button type="button" className="rk-dna-button" onClick={() => restart(address)}>Reload preview</button>
    </AppBar>
    <div className="rk-shift-body">
      <AppFrame app={app} address={address} round={round} title="Layout shift example" active example={example} onHelper={() => setHelp(true)}>
        {overlay && <ShiftMap entry={selected} />}
      </AppFrame>
      <div className="rk-shift-info">
        <label><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Hide shifts after input</label>
        {!rows.length ? <p role="status">{entries.length ? 'All shifts are filtered.' : status}</p> : <>
          <strong>Movement since navigation · {rows.length} shifts</strong>
          <div className="rk-shift-line" aria-hidden="true">{rows.map((row, i) =>
            <i key={i} style={{ left: row.position + '%', height: Math.min(100, 20 + 400 * row.score) + '%' }} data-picked={row === selected} />)}</div>
          <div className="rk-shift-list" role="group" aria-label="Shift timeline">
            {rows.map((row, i) => <button type="button" key={i} aria-pressed={row === selected} onClick={() => setChoice(row.at)}>
              {seconds(row.at)} · {row.parts.length ? row.parts[0].tag + ' moved ' + row.parts[0].distance + 'px' : 'Unknown element'}{row.isExpected && ' · after input'}
            </button>)}
          </div>
          <p>Score {selected.score.toFixed(4)} · {selected.width} × {selected.height}</p>
          <label><input type="checkbox" checked={overlay} onChange={() => setOverlay(!overlay)} /> Show recorded positions</label>
          <p>Dashed orange before · Solid blue after</p>
          {selected.parts.map((part, i) => <div key={i}><b>{part.tag}</b> · {part.dx}px horizontal · {part.dy}px vertical</div>)}
          <strong>Possible cause · {selected.hint.cause} {selected.hint.at !== null && 'at ' + seconds(selected.hint.at)}</strong>
          <p>{selected.hint.fix}</p>
        </>}
        <p>Positions are relative to the recorded viewport. Reload after resizing. Timing suggests possible causes.</p>
      </div>
    </div>
    {help && <HelperDialog onClose={() => setHelp(false)} />}
  </>;
}

export default function ShiftInspector() {
  const ref = useRef(null), [open, setOpen] = useState(false);
  useEffect(() => { if (open) ref.current.showModal(); }, [open]);
  return <>
    <button type="button" className="rk-dna-button" onClick={() => setOpen(true)}>Layout shifts</button>
    <dialog ref={ref} className="rk-source-dialog rk-shifts" aria-label="Layout shifts" onClose={(event) => {
      // React also delivers the nested helper's close event to this dialog.
      if (event.target === event.currentTarget) setOpen(false);
    }}>
      {open && <LiveShifts onClose={() => ref.current.close()} />}
    </dialog>
  </>;
}
