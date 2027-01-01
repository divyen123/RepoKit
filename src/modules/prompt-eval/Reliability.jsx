import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../../core/apiClient.js';
import { recordedAnswer } from '../../core/promptEval.js';
import { runTrials, trialPlan } from '../../core/promptReliability.js';
import { OUTPUT_LIMIT, dollars } from '../../core/sampleCost.js';
import TrialResults from './TrialResults.jsx';
import './reliability.css';

export default function Reliability({ busy, ...props }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="rk-dna-button" disabled={busy} onClick={() => setOpen(true)}>Test reliability</button>
    {open && <TrialDialog {...props} onClose={() => setOpen(false)} />}
  </>;
}

function TrialDialog({ project, saved, version, baseline, modelId, cases, evaluator, onClose }) {
  const dialog = useRef(null), stop = useRef(false);
  const [index, setIndex] = useState(0), [compare, setCompare] = useState(true);
  const [live, setLive] = useState(false), [repeats, setRepeats] = useState(3), [budget, setBudget] = useState('0.10');
  const [answers, setAnswers] = useState({}), [result, setResult] = useState(null), [progress, setProgress] = useState(null);
  const item = cases[index], versions = compare ? [version, baseline] : [version];
  const plan = trialPlan({ versions, modelId, item, evaluator, saved, repeats, budget });
  const blocked = plan.problem || (live && (!project ? 'Connect to a project and load your saved prompts first.' : plan.blocked));

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    return () => { stop.current = true; };
  }, []);
  useEffect(() => { if (!project) stop.current = true; }, [project]);

  const manual = !live && item ? versions.map((v) => Array.from({ length: repeats }, (_, i) => {
    const key = item.id + '|' + v.id + '|' + i;
    const initial = !i && recordedAnswer(item, v, modelId)?.text;
    return { key, id: v.id, text: answers[key] ?? (initial || '') };
  })) : [];
  const incomplete = manual.some((list) => list.some((row) => !row.text.trim()));

  async function start() {
    if (blocked || incomplete || progress) return;
    if (!live) { setResult({ rows: manual.flat() }); return; }
    stop.current = false;
    setProgress({ count: 0, spent: 0 });
    setResult(null);
    const next = await runTrials(plan, (body) => apiRequest(`/api/projects/${project}/evals/sample`, {
      method: 'POST', body, timeoutMs: 100_000,
    }), () => stop.current, (count, spent) => setProgress({ count, spent }));
    setResult(next);
    setProgress(null);
  }

  return (
    <dialog ref={dialog} aria-label="Prompt reliability" className="rk-source-dialog rk-trials" onCancel={() => { stop.current = true; }} onClose={onClose}>
      <header>
        <h2>Prompt reliability</h2>
        <button type="button" aria-label="Close reliability" className="rk-ws-icon-btn" onClick={() => { stop.current = true; dialog.current.close(); }}><X size={16} /></button>
      </header>
      <p>{modelId} · {evaluator.type.replaceAll('_', ' ')} · Repeat one case to check accuracy and consistency. Choose the comparison version in the test-case matrix.</p>
      <fieldset disabled={!!progress} onChange={() => setResult(null)}>
        <div className="rk-trial-controls">
          <label>Source<select value={live ? 'live' : 'local'} onChange={(e) => setLive(e.target.value === 'live')}>
            <option value="local">Pasted answers</option><option value="live">Live provider</option>
          </select></label>
          <label>Test case<select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {cases.map((c, i) => <option key={c.id} value={i}>Case {i + 1}</option>)}
          </select></label>
          <label>Trials per version<select value={repeats} onChange={(e) => setRepeats(Number(e.target.value))}>
            {Array.from({ length: 9 }, (_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}
          </select></label>
          <label><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Compare {version.id} with {baseline.id}</label>
        </div>
        {!plan.problem && <details>
          <summary>Review inputs for case {index + 1}</summary>
          {plan.trials.slice(0, versions.length).map(({ id, body }) => <pre key={id}>{id} · {JSON.stringify(body.variables, null, 2)}</pre>)}
        </details>}
        {live ? <>
          <label>Spending limit (USD)<input type="number" min="0" step="0.01" value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
          {!plan.problem && <p><b>{plan.trials.length} fresh calls · {dollars(plan.reserve)} reserved</b> at catalog rates. Each call allows up to {OUTPUT_LIMIT} output tokens. Actual provider pricing may differ.</p>}
          <p>Each trial sends the saved prompt and referenced inputs to the provider through your project. Samples skip the cache and stay out of saved runs. Stopping or closing prevents the next call. The current call can still be billed.</p>
        </> : !plan.problem && <>
          <p>Paste independent responses. The first box uses the matrix answer when available. These answers stay in this dialog.</p>
          <div className="rk-trial-columns">
            {manual.map((list) => <div key={list[0].id}>
              {list.map(({ key, id, text }, i) => <label key={key}>{id} · Trial {i + 1}
                <textarea rows={2} autoComplete="off" value={text} onChange={(e) => setAnswers({ ...answers, [key]: e.target.value })} />
              </label>)}
            </div>)}
          </div>
        </>}
      </fieldset>
      {blocked && <p role="status">{blocked}</p>}
      {progress ? <header>
        <p role="status">{progress.count} of {plan.trials.length} completed · ~{dollars(progress.spent)}</p>
        <button type="button" className="rk-dna-button" disabled={progress.stopping} onClick={() => {
          stop.current = true;
          setProgress({ ...progress, stopping: true });
        }}>{progress.stopping ? 'Stopping…' : 'Stop after this trial'}</button>
      </header> : <header>
        {incomplete && !blocked && <p>Fill in every trial to compare answers.</p>}
        <button className="rk-cta rk-ws-btn" type="button" disabled={!!blocked || incomplete} onClick={start}>{live ? 'Run live trials' : 'Check answers'}</button>
      </header>}
      {result?.error && <p role="alert">{result.error}</p>}
      {result?.stopped && <p role="status">Stopped after {result.rows.length} {result.rows.length === 1 ? 'trial' : 'trials'}.</p>}
      {!!result?.rows.length && <TrialResults {...{ result, versions, item, modelId, evaluator, live, repeats }} />}
    </dialog>
  );
}
