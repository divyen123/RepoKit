import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { delayedRoutes, fields, initialSlow, slowRequests, slowScenario } from '../../core/outage/slowServices.js';

const fallback = { works: 'Fallback found', hidden: 'Hidden failure', soft: 'Partial response', reply: 'Error response', hang: 'May hang' };

function Simulation({ map, close }) {
  const openSuite = useOpenSuite();
  const [service, setService] = useState(() => map.parts.find((p) => p.name === 'PostgreSQL')?.id ?? map.parts[0]?.id);
  const [index, setIndex] = useState(0), [values, setValues] = useState(initialSlow);
  const routes = useMemo(() => delayedRoutes(map, service), [map, service]);
  const route = routes[index], result = route && slowRequests(values, route);
  const plan = route && slowScenario(route, result);
  return <>
    <p>Estimate eight requests in sequence with all other services healthy. Retries can continue after the screen times out. No traffic is sent.</p>
    <div className="rk-config-results">
      <label>Service<select className="rk-ws-input" value={service} onChange={(e) => { setService(e.target.value); setIndex(0); }}>
        {map.parts.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
      </select></label>
      {route && <label>Dependent route<select className="rk-ws-input" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
        {routes.map((r, i) => <option key={i} value={i}>{r.method} {r.path}</option>)}
      </select></label>}
    </div>
    {!route ? <p>No dependent route found for this service.</p> : <>
      <p>Linked screens · {route.screens.join(', ') || 'None found'}<br />After failed attempts · {fallback[route.outcome] || 'No response'}</p>
      <div className="rk-slow-inputs">{fields.map(([key, label, , min, max]) =>
        <label key={key}>{label}<input className="rk-ws-input" type="number" min={min} max={max} value={values[key]}
          onChange={(e) => setValues({ ...values, [key]: e.target.value })} /></label>)}</div>
      {route.method !== 'GET' && Number(values.retries) > 0 && <p data-verdict="hides">Retries can repeat writes. Check that this operation is safe to repeat.</p>}
      {result.error ? <p role="alert">{result.error}</p> : <>
        <strong>{result.count} service attempts · {result.timeouts} screen timeouts · longest wait on server {result.longest} ms</strong>
        <div className="rk-slow-runs">{result.runs.map(({ outcome, attempts, visible, elapsed }, i) =>
          <details key={i}>
            <summary>
              <span>{i + 1}. {outcome} · {visible} ms</span>
              <span aria-hidden="true">{attempts.map(({ start, end, status }, n) =>
                <i key={n} data-verdict={status === 'Success' ? 'shows' : 'hides'} style={{ left: start / result.span * 100 + '%', width: (end - start) / result.span * 100 + '%' }} />)}
                {visible === Number(values.deadline) && <em style={{ left: visible / result.span * 100 + '%' }} />}
              </span>
            </summary>
            {attempts.map(({ start, end, status }, n) => <p key={n}>Attempt {n + 1} · {start}–{end} ms · {status}</p>)}
            {elapsed > visible && <p>Server continued for {elapsed - visible} ms after the screen timed out.</p>}
          </details>)}</div>
        <p>Expand a request to see attempts. Gaps show retry pauses. The vertical mark is the screen timeout.</p>
        {plan ? <>
          <p>Network Chaos adds up to 10 s per request. Timeouts simulate a lost connection, other failures return 500, and responses or fallbacks reach the server. {!plan.path && 'Enter a concrete path before starting.'}</p>
          <footer><button type="button" className="rk-cta rk-ws-btn" onClick={() => { close(); openSuite('network-chaos', { kind: 'slow', plan }); }}>Review in Network Chaos</button></footer>
        </> : <p>Choose a supported HTTP method and relative path to review in Network Chaos.</p>}
      </>}
    </>}
  </>;
}

export default function SlowServices({ map }) {
  const dialog = useRef(null), [opened, setOpened] = useState(false);
  const close = () => dialog.current.close();
  return <>
    <button type="button" className="rk-dna-button" onClick={() => { setOpened(true); dialog.current.showModal(); }}>Slow services</button>
    <dialog ref={dialog} className="rk-source-dialog rk-config rk-slow" aria-label="Slow services">
      <header><h2>Slow services</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close slow services" onClick={close}><X size={16} /></button>
      </header>
      {opened && <Simulation map={map} close={close} />}
    </dialog>
  </>;
}
