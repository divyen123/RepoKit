import { Check, Circle, Copy, Crosshair, FileCode, ImageDown, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { useWorkspace } from '../../context/useWorkspace.js';
import { bugSearch, PARTS, promptOf, REPORT_FIELDS, REPORT_HINT } from '../../core/helper/report.js';
import { copyToClipboard, downloadBlob } from '../../core/download.js';
import { bugExample } from '../../data/bugExample.js';
import { MAX_ACTIONS } from '../../core/helper/playwright.js';
import AppBar from '../frontend/AppBar.jsx';
import AppFrame from '../frontend/AppFrame.jsx';
import HelperDialog from '../frontend/HelperDialog.jsx';
import TestGenerator from './TestGenerator.jsx';
import Verification from './Verification.jsx';
import { useRecording } from './useRecording.js';
import './bug-reporter.css';

const countOf = (report, part) => ({ errors: report.errors?.length, requests: report.requests?.length })[part];
const isEmpty = (report, part) => countOf(report, part) === 0 || (part === 'classes' && !report.classes);

/** Point at a bug in a running app, drag a red box over it, and copy one short prompt with everything about it. */
export default function BugReporterSuite({ active, focus }) {
  const openSuite = useOpenSuite();
  const { state, dispatch } = useWorkspace();
  const { onOpenFolder } = usePage();
  const [address, setAddress] = useState(null), [round, setRound] = useState(0), [step, setStep] = useState('idle'), [reports, setReports] = useState([]), [openId, setOpenId] = useState(null), [without, setWithout] = useState([]), [copied, setCopied] = useState(null), [isAsking, setIsAsking] = useState(false);
  const [generating, setGenerating] = useState(false);
  const scenario = focus?.kind === 'scenario' ? focus.plan : null;
  function onMessage(message, recording) {
    if (message.type === 'here') setStep('idle');
    if (message.type === 'picking') setStep('picking');
    if (message.type !== 'report') return;
    setStep('idle');
    if (!message.report?.page || !message.report.box) return;
    const id = Date.now();
    setReports((old) => [...old, { ...message.report, id, details: {}, recording }].slice(-12)); setOpenId(id);
  }
  const { app, draft, enabled, supported, toggle, clear } = useRecording({ active, address, onMessage });
  const report = reports.find(({ id }) => id === openId) || null, text = report && promptOf(report, report.details, without);
  const isCopied = copied?.id === openId && copied?.text === text;
  const change = (field, value) => setReports((items) => items.map((item) => item.id === openId ? { ...item, details: { ...item.details, [field]: value } } : item));
  const remove = (id) => { const rest = reports.filter((old) => old.id !== id); setReports(rest); if (id === openId) setOpenId(rest.at(-1)?.id ?? null); };
  function findFiles() {
    dispatch({ type: 'SET_SMART_DRAFT', draft: bugSearch(report, state.files) });
    openSuite('hub');
  }
  async function copy() {
    if (!(await copyToClipboard(text)).ok) return;
    const result = { id: openId, text };
    setCopied(result);
    setTimeout(() => setCopied((current) => current === result ? null : current), 1500);
  }

  return (
    <div className="rk-fe-module rk-bug">
      <AppBar key={address || 'example'} address={address} onAddress={(next) => { clear(); setAddress(next); setRound(round + 1); setStep('idle'); }} onHelper={() => setIsAsking(true)}>
        <button type="button" className="rk-dna-button" aria-pressed={enabled} disabled={!supported || app.step !== 'here' || step === 'picking'} onClick={toggle}>
          {enabled ? <Square aria-hidden="true" /> : <Circle aria-hidden="true" />} {enabled ? 'Stop recording' : draft ? 'Record again' : 'Start recording'}
        </button>
        <button type="button" className="rk-cta rk-ws-btn" disabled={app.step !== 'here' || step === 'picking'} onClick={() => app.post({ type: 'report' })}><Crosshair aria-hidden="true" /> {step === 'picking' ? 'Click it in the app' : 'Point at a bug'}</button>
      </AppBar>
      {(scenario || draft || (app.step === 'here' && !supported)) && <div className="rk-bug-record">
        {scenario && <span>Playwright export includes {scenario.method} {scenario.path}. Record actions in your app and mark a bug. The scenario runs only in the exported test.</span>}
        {app.step === 'here' && !supported && <span>Update the RepoKit helper to record actions.</span>}
        {draft && <><span role="status">{draft.actions.length} of {MAX_ACTIONS} actions {enabled ? '· Recording' : 'recorded'} · Field values omitted. Point at a bug to attach these steps.</span>
          <button type="button" disabled={step === 'picking'} className="rk-dna-button" onClick={clear}>Discard recording</button></>}
      </div>}
      <div className="rk-fe-body">
        <AppFrame app={app} round={round} address={address} example={bugExample} title="Harbor House, your stay" active={active} onHelper={() => setIsAsking(true)} />
        <aside aria-label="Bug reports">
          {reports.length > 1 && <div className="rk-bug-list" role="group" aria-label="Reports">{reports.map((item, i) => <button key={item.id} type="button" aria-pressed={item.id === openId} title={item.name} onClick={() => setOpenId(item.id)}>{i + 1}</button>)}</div>}
          <div className="rk-scroll" key={openId}>
            {!report ? (
              <div className="rk-bug-start">
                <h3>Mark the bug in your app</h3>
                <ol><li>Use the app until you see what is wrong. In the example, the price runs out of its box, and “Pay now” fails.</li><li>Press “Point at a bug” and click the part.</li><li>Drag a red box over what is wrong.</li></ol>
                <p>Add steps, what you expected and what happened. Review the prompt with the file, styles, console errors and failed requests before copying it.</p>
                <p>For a Playwright test, choose <strong>Start recording</strong> before you reproduce the bug. Field values become placeholders. Mark the bug, then choose <strong>Generate test</strong>.</p>
              </div>
            ) : (
              <div className="rk-bug-report">
                <header><h3>{report.name}</h3><button type="button" className="rk-ws-icon-btn" aria-label="Delete this report" title="Delete" onClick={() => remove(report.id)}><Trash2 aria-hidden="true" /></button></header>
                <button type="button" className="rk-dna-button" onClick={() => setGenerating(true)}>
                  <FileCode aria-hidden="true" /> Generate test {report.recording && `· ${report.recording.actions.length} action${report.recording.actions.length === 1 ? '' : 's'}`}
                </button>
                <Verification report={report} onUpdate={(patch) => setReports((items) => items.map((item) => item.id === openId
                  ? { ...item, verification: { ...item.verification, ...patch } } : item))} />
                <p className="rk-fe-code">{report.file ? <code>{report.file}{report.line ? `:${report.line}` : ''}</code> : 'Its file is not known. Apps built for users have no file names, so use the app while you develop it.'}</p>
                <button type="button" className="rk-dna-button" onClick={state.repoName ? findFiles : onOpenFolder}>
                  {state.repoName ? 'Find files in Smart Context' : 'Open a project to find files'}
                </button>
                {report.picture?.startsWith('data:image/png') && <img src={report.picture} alt={`${report.name} with a red box`} />}
                <p className="rk-bug-hint">{REPORT_HINT}</p>
                {REPORT_FIELDS.map(({ id, label, placeholder, rows }) => (
                  <label key={id} className="rk-fe-words">
                    {label}
                    <textarea rows={rows} autoComplete="off" placeholder={placeholder} value={report.details[id] || ''} onChange={(event) => change(id, event.target.value)} />
                  </label>
                ))}
                <fieldset><legend>In the prompt</legend>{PARTS.map(([id, label]) => <label key={id} data-empty={isEmpty(report, id) || undefined}><input type="checkbox" checked={!without.includes(id) && !isEmpty(report, id)} disabled={isEmpty(report, id)} onChange={() => setWithout(without.includes(id) ? without.filter((other) => other !== id) : [...without, id])} /> {label}{countOf(report, id) > 0 && <span>{countOf(report, id)}</span>}</label>)}</fieldset>
                <pre tabIndex={0} aria-label="The prompt"><code>{text}</code></pre>
              </div>
            )}
          </div>
          {report && <footer><button type="button" className="rk-cta rk-ws-btn" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy prompt'}</button>{report.picture?.startsWith('data:image/png') && <button type="button" className="rk-dna-button" onClick={async () => downloadBlob('bug.png', await (await fetch(report.picture)).blob())}><ImageDown aria-hidden="true" /> Save picture</button>}<small>{text.length.toLocaleString('en')} characters</small></footer>}
        </aside>
      </div>
      {isAsking && <HelperDialog onClose={() => setIsAsking(false)} />}
      {active && generating && report && <TestGenerator report={report} scenario={scenario} onClose={() => setGenerating(false)} />}
    </div>
  );
}
