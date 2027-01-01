import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { configurationImpact } from '../../core/outage/configuration.js';
import { downloadTextFile } from '../../core/download.js';

const screenText = { shows: 'Tells the user', hides: 'Hides the failure', unsure: 'Uncertain', check: 'Check this screen' };
const routeText = { works: 'Fallback found', reply: 'Error response', hidden: 'Hidden error', crash: 'No response', hang: 'May hang', soft: 'Partial response', check: 'Check this route' };

export default function Configuration({ map, analysis, onApply }) {
  const dialog = useRef(null);
  const [missing, setMissing] = useState([]), [search, setSearch] = useState(''), [overrides, setOverrides] = useState(new Map());
  const keys = analysis.scan?.targets?.filter(({ kind }) => kind === 'env') || [];
  const selected = analysis.configuration;
  const links = missing.length && selected?.target.ids === missing ? selected.result.links : null;
  const failure = analysis.scan?.error || (selected?.target.ids === missing && selected.result.error);
  const report = useMemo(() => links && configurationImpact(map, links, overrides), [map, links, overrides]);
  function choose(next) {
    setMissing(next);
    if (next.length) analysis.trace('configuration', { kind: 'configuration', ids: next });
  }
  return <>
    <button className="rk-dna-button" type="button" onClick={() => dialog.current.showModal()}>Missing configuration</button>
    <dialog ref={dialog} aria-label="Missing configuration" className="rk-source-dialog rk-config">
      <header><h2>Missing configuration</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close configuration" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      <p>Select keys to simulate as missing. Values and files stay unchanged. This preview starts with every service on.</p>
      {!keys.length ? <p>No environment keys detected. Use named references such as <code>process.env.DATABASE_URL</code>.</p> : <>
        <input className="rk-ws-input" type="search" aria-label="Filter configuration keys" placeholder="Find a key" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="rk-config-keys">{keys.filter((item) => item.label.toLowerCase().includes(search.toLowerCase())).map(({ id, label }) =>
          <label key={id}><input type="checkbox" checked={missing.includes(id)} onChange={() => choose(missing.includes(id) ? missing.filter((key) => key !== id) : [...missing, id])} />{label}</label>)}</div>
        {missing.length > 0 && !report && <p role="status">{failure ? 'Could not trace these keys.' : 'Tracing configuration…'}</p>}
        {report && <>
          <p>Automatic matches use a shared initialization line or service key. Adjust the service if needed. References without a simulated failure are marked for review.</p>
          {report.keys.map(({ key, services, uses }) => <div key={key} className="rk-config-key">
            <label>{key}<select aria-label={'Service for ' + key} className="rk-ws-input" value={overrides.get(key) ?? 'auto'} onChange={(e) => {
              const next = new Map(overrides);
              if (e.target.value === 'auto') next.delete(key); else next.set(key, e.target.value);
              setOverrides(next);
            }}>
              <option value="auto">Automatic</option><option value="">Trace references only</option>
              {map.parts.filter((part) => part.kind !== 'server').map((part) => <option key={part.id} value={part.id}>{part.name} {part.detail}</option>)}
            </select></label>
            <p>{services.length ? services.join(', ') : 'No service linked'} · {uses.length ? uses.map((u) => u.path + ':' + u.line).join(', ') : 'No direct use found'}</p>
          </div>)}
          <div className="rk-config-results">
            <section aria-label="Configuration routes"><h3>Routes ({report.routes.length})</h3>
              {report.routes.map((route, i) => <p key={i} title={route.path + ':' + route.line}><code>{route.name}</code> · {routeText[route.outcome] || 'Check this route'}</p>)}
            </section>
            <section aria-label="Configuration screens"><h3>Screens ({report.screens.length})</h3>
              {report.screens.map(({ path, name, verdict }) => <p key={path} title={path} data-verdict={verdict}><b>{name}</b> · {screenText[verdict]}</p>)}
            </section>
          </div>
          <p>Static paths can miss dynamic configuration, defaults and startup checks. Adding failures keeps switches already turned off.</p>
          <footer>
            <button type="button" className="rk-dna-button" onClick={() => { choose([]); setOverrides(new Map()); setSearch(''); }}>Reset keys</button>
            <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('configuration-impact.json', JSON.stringify(report, null, 2), 'application/json')}>Export impact</button>
            {onApply && <button type="button" className="rk-cta rk-ws-btn" disabled={!report.disabled.length} onClick={() => { onApply(report.disabled); dialog.current.close(); }}>Add failures to map</button>}
          </footer>
        </>}
      </>}
    </dialog>
  </>;
}
