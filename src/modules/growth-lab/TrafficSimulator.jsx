import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadTextFile } from '../../core/download.js';
import { MAX_RATE, simulateTraffic, validRate } from '../../core/growth/traffic.js';
import { fullNumber, kindOf } from '../../core/growth/words.js';

function Rate({ name, value, set }) {
  return <input className="rk-ws-input" aria-label={name} type="number" min={0} max={MAX_RATE} step={1} value={value}
    aria-invalid={!validRate(value)} onChange={(e) => set(e.target.value)} />;
}

const perMinute = (value) => Math.round(value).toLocaleString('en-US');
const tone = (value) => value > 0 ? 'var(--ok-text)' : value < 0 ? 'var(--err-text)' : undefined;

export default function TrafficSimulator({ lanes, rows, tried, fixes, onToggle, onPause, disabled, options, quiet }) {
  const dialog = useRef(null);
  const [rates, setRates] = useState(new Map()), [all, setAll] = useState('1');
  const [open, setOpen] = useState(false), [search, setSearch] = useState(''), [limit, setLimit] = useState(50);
  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal();
  }, [open]);
  const costs = useMemo(() => !open ? [] : lanes.map(({ route, total, baseRead }) => ({
    id: route.id, name: `${kindOf(route)} ${route.path}`,
    base: baseRead, current: total.read,
  })), [open, lanes]);
  const invalid = costs.find(({ id }) => !validRate(rates.get(id) ?? 1));
  const totals = useMemo(() => invalid ? null : simulateTraffic(costs, rates), [invalid, costs, rates]);
  const shown = costs.map((cost, i) => ({ cost, result: totals?.endpoints[i] })).filter(({ cost }) => cost.name.toLowerCase().includes(search.trim().toLowerCase()));
  const highest = totals?.endpoints.reduce((best, row) => row.after > (best?.after || 0) ? row : best, null);
  function save() {
    const data = { tableRows: rows, assumptions: options, unit: 'rows read per minute', activeFixes: tried.map(({ title }) => title), ...totals };
    downloadTextFile('traffic-estimate.json', JSON.stringify(data, null, 2), 'application/json');
  }
  return <>
    <button type="button" className="rk-dna-button" disabled={disabled} onClick={() => { onPause(); setOpen(true); }}>Traffic simulator</button>
    <dialog ref={dialog} className="rk-source-dialog rk-traffic" aria-label="Traffic simulator" onClose={() => setOpen(false)}>
      {open && <>
      <header><h2>Traffic simulator</h2>
        <button type="button" className="rk-ws-icon-btn" onClick={() => dialog.current.close()} aria-label="Close traffic simulator"><X /></button>
      </header>
      <p>Estimate rows read per minute at the current slider size ({fullNumber(rows)} rows). Set the requests per minute for each route. Use 0 to exclude one. This sends no traffic.</p>
      <div className="rk-traffic-actions">
        <Rate name="Rate for every route" value={all} set={setAll} />
        <button type="button" className="rk-dna-button" disabled={!validRate(all)} onClick={() => setRates(new Map(costs.map(({ id }) => [id, Number(all)])))}>Set all rates</button>
        <input type="search" className="rk-ws-input" aria-label="Filter traffic routes" placeholder="Find a route" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(50); }} />
      </div>
      {invalid ? <p role="alert">{invalid.name} needs a whole number between 0 and 1,000,000.</p> :
        <dl aria-label="Estimated rows per minute" aria-live="polite">
          <div><dt>Requests/min</dt><dd>{perMinute(totals.requests)}</dd></div>
          <div><dt>Before fixes</dt><dd>{perMinute(totals.before)}</dd></div>
          <div><dt>With {tried.length} active {tried.length === 1 ? 'fix' : 'fixes'}</dt><dd>{perMinute(totals.after)}</dd></div>
          <div><dt>Rows saved/min</dt><dd style={{ color: tone(totals.saved) }}>{perMinute(totals.saved)}{totals.percent !== null && <small> ({totals.percent}%)</small>}</dd></div>
        </dl>}
      {highest && <p>Most reads with current fixes · <strong>{highest.name}</strong> ({perMinute(highest.after)} rows/min)</p>}
      <div className="rk-traffic-routes rk-scroll">
        <table>
          <thead><tr><th>Route</th><th>Requests/min</th><th>Before</th><th>After</th><th>Saved</th></tr></thead>
          <tbody>{shown.slice(0, limit).map(({ cost: { id, name }, result }) => <tr key={id}>
            <th scope="row">{name}</th>
            <td><Rate name={`Requests per minute for ${name}`} value={rates.get(id) ?? 1} set={(value) => setRates(new Map(rates).set(id, value))} /></td>
            <td>{result ? perMinute(result.before) : '—'}</td><td>{result ? perMinute(result.after) : '—'}</td>
            <td style={{ color: tone(result?.saved) }}>{result ? perMinute(result.saved) : '—'}</td>
          </tr>)}</tbody>
        </table>
        {!shown.length && <p>No matching routes.</p>}
        {shown.length > limit && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 50)}>Show more routes</button>}
      </div>
      {fixes.length > 0 && <details>
        <summary>Try fixes ({tried.length} of {fixes.length} active)</summary>
        <div>{fixes.map((fix) => <label key={fix.id}><input type="checkbox" checked={tried.includes(fix)} onChange={() => onToggle(fix)} />{fix.title}</label>)}</div>
      </details>}
      <footer>
        <p>Totals include all modeled routes, even when filtered. {quiet > 0 && `${quiet} without modeled queries excluded. `}Estimates use the same assumptions as Growth Lab.</p>
        <button className="rk-dna-button" type="button" disabled={!!invalid} onClick={save}>Export traffic JSON</button>
      </footer>
      </>}
    </dialog>
  </>;
}
