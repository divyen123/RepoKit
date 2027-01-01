import { ArrowDown, ArrowUp, ListOrdered, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { downloadTextFile } from '../../core/download.js';
import { scenarioRoute, defaultScenario, MAX_STEPS, METHODS, RESPONSES, scenarioError, scenarioResults, stepFor } from '../../core/helper/scenario.js';

const titles = { '429': '429 · Rate limited', '503': '503 · Unavailable', '500': '500 · Server error', offline: 'No connection', pass: 'Normal response' };

function Step({ step, index, update, move, length }) {
  const n = index + 1;
  return <li>
    <b>{n}</b>
    <label>Response<select className="rk-ws-input" aria-label={`Response ${n}`} value={step.answer}
      onChange={(e) => update({ ...stepFor(e.target.value), delay: step.delay })}>
      {RESPONSES.map((answer) => <option key={answer} value={answer}>{titles[answer]}</option>)}
    </select></label>
    <label>Delay (ms)<input className="rk-ws-input" type="number" aria-label={`Delay ${n}`} min={0} max={10000} value={step.delay}
      onChange={(e) => update({ ...step, delay: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
    {step.answer === '429' && <label>Retry-After (s)<input className="rk-ws-input" type="number" aria-label={`Retry-After ${n}`} min={0} max={120} value={step.retry}
      onChange={(e) => update({ ...step, retry: e.target.value === '' ? '' : Number(e.target.value) })} /></label>}
    <div>
      <button type="button" className="rk-ws-icon-btn" aria-label={`Move step ${n} up`} disabled={!index} onClick={() => move(-1)}><ArrowUp /></button>
      <button type="button" className="rk-ws-icon-btn" aria-label={`Move step ${n} down`} disabled={n === length} onClick={() => move(1)}><ArrowDown /></button>
      <button type="button" className="rk-ws-icon-btn" aria-label={`Remove step ${n}`} disabled={length === 1} onClick={() => update(null)}><X /></button>
    </div>
  </li>;
}

export default function ScenarioBuilder({ pull, levers, ready, supported, example, start, incoming }) {
  const dialog = useRef(null);
  const [handled, setHandled] = useState(null);
  const openSuite = useOpenSuite();
  const [plan, setPlan] = useState(() => ({ ...defaultScenario(), path: example ? '/api/weather' : '' }));
  const [saved, setSaved] = useState([]), [name, setName] = useState('');
  const { steps } = plan, problem = scenarioError(plan);
  const setSteps = (next) => setPlan({ ...plan, steps: next });
  function move(i, direction) {
    const next = [...steps];
    next.splice(i + direction, 0, ...next.splice(i, 1));
    setSteps(next);
  }
  function begin() {
    const scenario = { ...plan, id: Date.now(), index: 0 };
    start(scenario);
    pull({ scenario });
    dialog.current.close();
  }
  return <>
    <button type="button" className="rk-dna-button" onClick={() => dialog.current.showModal()}><ListOrdered />Scenario builder</button>
    {incoming && handled !== incoming && <>
      <button type="button" className="rk-dna-button" onClick={() => {
        setPlan(incoming); setHandled(incoming); dialog.current.showModal();
      }}>Review slow service</button>
      <button type="button" className="rk-ws-ghost-btn" onClick={() => setHandled(incoming)}>Dismiss</button>
    </>}
    <dialog ref={dialog} className="rk-source-dialog rk-scenario" aria-label="Scenario builder">
      <header><h2>Scenario builder</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close scenario builder" onClick={() => dialog.current.close()}><X /></button>
      </header>
      <p>Each matching request uses the next step. Match the exact path on any host, ignoring query strings. A normal response reaches the server. Other steps are simulated. Delay holds the response.</p>
      <div>
        <label>Method<select value={plan.method} className="rk-ws-input" onChange={(e) => setPlan({ ...plan, method: e.target.value })}>
          {METHODS.map((method) => <option key={method}>{method}</option>)}
        </select></label>
        <label>Request path<input className="rk-ws-input" placeholder="/api/weather" value={plan.path} onChange={(e) => setPlan({ ...plan, path: e.target.value })} /></label>
        <button type="button" className="rk-dna-button" onClick={() => setSteps(defaultScenario().steps)}>Reset steps</button>
      </div>
      <ol>{steps.map((step, index) => <Step key={index} index={index} step={step} length={steps.length}
        update={(value) => setSteps(steps.map((s, i) => i === index ? value : s).filter(Boolean))}
        move={(direction) => move(index, direction)} />)}</ol>
      <div><button type="button" disabled={steps.length >= MAX_STEPS} className="rk-dna-button" onClick={() => setSteps([...steps, stepFor('pass')])}>Add step</button>
        <label>Scenario name<input maxLength={60} className="rk-ws-input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <button type="button" className="rk-dna-button" disabled={!!problem || !name.trim() || saved.some((s) => s.name === name.trim())}
          onClick={() => { setSaved([...saved, { name: name.trim(), plan }]); setName(''); }}>Save in this tab</button>
      </div>
      {!!saved.length && <div>Saved {saved.map((s) => <span key={s.name}>
        <button type="button" className="rk-dna-button" onClick={() => setPlan(s.plan)}>{s.name}</button>
        <button type="button" aria-label={'Remove ' + s.name} className="rk-ws-icon-btn" onClick={() => setSaved(saved.filter((x) => x !== s))}><X /></button>
      </span>)}</div>}
      {problem && <p role="alert">{problem}</p>}
      {ready && !supported && <p role="alert">Update the RepoKit helper to run scenarios.</p>}
      {plan.method !== 'GET' && <p>Use a test environment. Normal responses and requests after the last step can write to the server.</p>}
      <footer><p>Starting replaces current levers. The helper never sends retries.</p>
        <button className="rk-dna-button" type="button" disabled={!!problem} onClick={() => downloadTextFile('scenario.js', '// Inside a Playwright test, before page.goto()\n' + scenarioRoute(plan))}>Export Playwright route</button>
        <button className="rk-dna-button" type="button" disabled={!!problem} onClick={() => { dialog.current.close(); openSuite('bug-reporter', { kind: 'scenario', plan }); }}>Build test in Bug Reporter</button>
        <button className="rk-cta rk-ws-btn" type="button" disabled={!ready || !supported || !!problem || !!levers.scenario} onClick={begin}>Start scenario</button>
      </footer>
    </dialog>
  </>;
}

export function Timeline({ run, requests, active, stop, dismiss }) {
  const results = scenarioResults(run, requests);
  return <section className="rk-retry-result rk-scenario-run" aria-label="Scenario progress">
    <strong>{run.method} {run.path}</strong>
    <ol>{results.map(({ status, notes }, i) => <li key={i}>
      {i + 1}. {titles[run.steps[i].answer]} · <b>{!active && status === 'Waiting' ? 'Unused' : status}</b>
      {notes && <p>{notes}</p>}
    </li>)}</ol>
    <button className="rk-dna-button" type="button" onClick={active ? stop : dismiss}>{active ? 'Stop scenario' : 'Dismiss scenario'}</button>
  </section>;
}
