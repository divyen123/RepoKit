import { Check, Copy, Crosshair, ImageDown, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { PARTS, promptOf } from '../../core/helper/report.js';
import { copyToClipboard, downloadBlob } from '../../core/download.js';
import { bugExample } from '../../data/bugExample.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';
import AppBar from '../frontend/AppBar.jsx';
import AppFrame from '../frontend/AppFrame.jsx';
import HelperDialog from '../frontend/HelperDialog.jsx';
import './bug-reporter.css';

const countOf = (report, part) => ({ errors: report.errors?.length, requests: report.requests?.length })[part];
const isEmpty = (report, part) => countOf(report, part) === 0 || (part === 'classes' && !report.classes);

/** Point at a bug in a running app, drag a red box over it, and copy one short prompt with everything about it. */
export default function BugReporterSuite({ active }) {
  const [address, setAddress] = useState(null), [round, setRound] = useState(0), [step, setStep] = useState('idle'), [reports, setReports] = useState([]), [openId, setOpenId] = useState(null), [without, setWithout] = useState([]), [isCopied, setIsCopied] = useState(false), [isAsking, setIsAsking] = useState(false);
  const onMessage = useCallback((message) => {
    if (message.type === 'here') setStep('idle');
    if (message.type === 'picking') setStep('picking');
    if (message.type !== 'report') return;
    setStep('idle');
    if (!message.report?.page || !message.report.box) return;
    const id = Date.now();
    setReports((old) => [...old, { ...message.report, id, note: '' }].slice(-12)); setOpenId(id);
  }, []);
  const app = useLiveApp({ address, onMessage }), report = reports.find(({ id }) => id === openId) || null, text = report && promptOf(report, report.note, without);
  const change = (next) => setReports(reports.map((old) => (old.id === openId ? { ...old, ...next } : old))), remove = (id) => { const rest = reports.filter((old) => old.id !== id); setReports(rest); if (id === openId) setOpenId(rest.at(-1)?.id ?? null); };
  async function copy() { setIsCopied((await copyToClipboard(text)).ok); setTimeout(() => setIsCopied(false), 1500); }

  return (
    <div className="rk-fe-module rk-bug">
      <AppBar key={address || 'example'} address={address} onAddress={(next) => { setAddress(next); setRound(round + 1); setStep('idle'); }} onHelper={() => setIsAsking(true)}>
        <button type="button" className="rk-cta rk-ws-btn" disabled={app.step !== 'here' || step === 'picking'} onClick={() => app.post({ type: 'report' })}><Crosshair aria-hidden="true" /> {step === 'picking' ? 'Click it in the app' : 'Point at a bug'}</button>
      </AppBar>
      <div className="rk-fe-body">
        <AppFrame app={app} round={round} address={address} example={bugExample} title="Harbor House, your stay" active={active} onHelper={() => setIsAsking(true)} />
        <aside aria-label="Bug reports">
          {reports.length > 1 && <div className="rk-bug-list" role="group" aria-label="Reports">{reports.map((item, i) => <button key={item.id} type="button" aria-pressed={item.id === openId} title={item.name} onClick={() => setOpenId(item.id)}>{i + 1}</button>)}</div>}
          <div className="rk-scroll">
            {!report ? (
              <div className="rk-bug-start">
                <h3>Show the bug instead of describing it</h3>
                <ol><li>Use the app until you see what is wrong. In the example, the price runs out of its box, and “Pay now” fails.</li><li>Press “Point at a bug” and click the part.</li><li>Drag a red box over what is wrong.</li></ol>
                <p>You get one prompt for your coding agent. It has the file and line, the sizes, the classes, the last console errors and the requests that failed. Passwords and keys are taken out.</p>
              </div>
            ) : (
              <div className="rk-bug-report">
                <header><h3>{report.name}</h3><button type="button" className="rk-ws-icon-btn" aria-label="Delete this report" title="Delete" onClick={() => remove(report.id)}><Trash2 aria-hidden="true" /></button></header>
                <p className="rk-fe-code">{report.file ? <code>{report.file}{report.line ? `:${report.line}` : ''}</code> : 'Its file is not known. Apps built for users have no file names, so use the app while you develop it.'}</p>
                {report.picture?.startsWith('data:image/png') && <img src={report.picture} alt={`${report.name} with a red box`} />}
                <label className="rk-fe-words">What is wrong with it?<textarea rows={2} value={report.note} placeholder="The price runs over the edge of the box" onChange={(event) => change({ note: event.target.value })} /></label>
                <fieldset><legend>In the prompt</legend>{PARTS.map(([id, label]) => <label key={id} data-empty={isEmpty(report, id) || undefined}><input type="checkbox" checked={!without.includes(id) && !isEmpty(report, id)} disabled={isEmpty(report, id)} onChange={() => setWithout(without.includes(id) ? without.filter((other) => other !== id) : [...without, id])} /> {label}{countOf(report, id) > 0 && <span>{countOf(report, id)}</span>}</label>)}</fieldset>
                <pre tabIndex={0} aria-label="The prompt"><code>{text}</code></pre>
              </div>
            )}
          </div>
          {report && <footer><button type="button" className="rk-cta rk-ws-btn" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy prompt'}</button>{report.picture?.startsWith('data:image/png') && <button type="button" className="rk-dna-button" onClick={async () => downloadBlob('bug.png', await (await fetch(report.picture)).blob())}><ImageDown aria-hidden="true" /> Save picture</button>}<small>{text.length.toLocaleString('en')} characters</small></footer>}
        </aside>
      </div>
      {isAsking && <HelperDialog onClose={() => setIsAsking(false)} />}
    </div>
  );
}
