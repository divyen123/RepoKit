import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadTextFile } from '../../core/download.js';
import { controls, defaults, distribution, workloads } from '../../core/growth/distribution.js';

const format = (v) => v == null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const metrics = [
  ['evenReads', 'Route reads · even ownership'], ['skewedReads', 'Route reads · uneven ownership'],
  ['offset', 'Offset entries visited'], ['cursor', 'Cursor entries visited'],
  ['hotReads', 'Extra key lookups'], ['perRecord', 'Lookups per frequent record'],
  ['baseEntries', 'Existing index entries added'], ['extraEntries', 'Extra index entries added'],
];

function Results({ data }) {
  const { biggest, others, normal, seasonal, settings, active, existing } = data;
  return <>
    <dl>
      <div><dt>Largest group</dt><dd>{format(biggest.matches)} rows</dd></div>
      <div><dt>Per smaller group</dt><dd>{format(others.matches)} rows</dd></div>
      <div><dt>Peak route calls</dt><dd>{format(seasonal.calls)}/min</dd></div>
    </dl>
    <div className="flex h-2 overflow-hidden rounded-md bg-[var(--border-strong)]" aria-hidden="true">
      <div className="bg-[var(--accent)]" style={{ width: biggest.matches / data.rows * 100 + '%' }} />
    </div>
    {normal.skewedReads !== null ? <p>Per request · {format(biggest.read)} rows read for the largest group and {format(others.read)} for a smaller group.
      {' '}This changes the selected equality filter only. Active fixes apply to both estimates. A full scan or limit may keep reads unchanged.</p>
      : <p>No supported nonunique equality filter found for this table. Compare the standalone list, lookup and insert scenarios below.</p>}
    <div className="overflow-auto">
      <table className="w-full text-left tabular-nums">
        <thead><tr><th>Estimated work per minute</th><th>Normal</th><th>Peak ×{settings.peak}</th></tr></thead>
        <tbody>{metrics.filter(([key]) => normal[key] !== null).map(([key, label]) => <tr key={key} className="border-t border-[var(--border-subtle)]">
          <th scope="row" className="py-1 font-medium">{label}</th><td>{format(normal[key])}</td><td>{format(seasonal[key])}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>At page {settings.page}, a cursor could skip {format(seasonal.offset - seasonal.cursor)} entry visits per peak minute. This separate list model assumes an ordered index, a previous cursor and one page per request. It excludes seek costs. Pages past the end count zero cursor entries.</p>
    <p>Extra point lookups are spread evenly across the frequent records. Each insert adds one entry per index. This table has {existing} detected indexes, {active} from active fixes and {settings.indexes} proposed here for write estimates only.</p>
    <footer>
      <p>Estimates only. No traffic is sent. Fractional group sizes are averages.</p>
      <button className="rk-dna-button" type="button" onClick={() => downloadTextFile('data-distribution.json', JSON.stringify(data, null, 2), 'application/json')}>Export distribution</button>
    </footer>
  </>;
}

export default function Distribution({ model, lanes, rows, options, fixes, selected, onPause, disabled }) {
  const dialog = useRef(null);
  const [values, setValues] = useState(defaults), [open, setOpen] = useState(false), [index, setIndex] = useState(0);
  const choices = useMemo(() => open ? workloads(lanes, model) : [], [model, lanes, open]);
  const choice = choices[index];
  const data = useMemo(() => open && distribution(model, choice, rows, options, fixes, values), [open, model, choice, rows, options, fixes, values]);
  function show() {
    onPause();
    const all = workloads(lanes, model);
    const selectedIndex = all.findIndex((item) => item.route.id === selected);
    const indexed = all.findIndex(({ table, column }) => column && table.indexes.some((entry) => entry.columns[0] === column));
    setIndex(selectedIndex === -1 ? Math.max(0, indexed) : selectedIndex);
    setOpen(true);
    dialog.current.showModal();
  }
  return <>
    <button type="button" className="rk-dna-button" disabled={disabled} onClick={show}>Data distribution</button>
    <dialog className="rk-source-dialog rk-traffic" ref={dialog} aria-label="Data distribution" onClose={() => setOpen(false)}>
      <header>
        <h2>Data distribution</h2>
        <button className="rk-ws-icon-btn" aria-label="Close distribution" type="button" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      {open && <>
        <p>Use one large customer or group and divide the remaining rows and traffic evenly. This simulation leaves the main slider, fixes and traffic rates unchanged.</p>
        <select className="rk-ws-input" aria-label="Route and grouping field" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {choices.map((item, i) => <option key={i} value={i}>{item.name}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {controls.map(([key, label, , min, max]) => <label className="flex min-w-0 flex-col gap-1" key={key}>{label}
            <input className="rk-ws-input max-w-full" type="number" min={min} max={max} step={1} value={values[key]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
          </label>)}
          <button type="button" className="rk-dna-button self-end" onClick={() => setValues(defaults)}>Reset inputs</button>
        </div>
        {data.error ? <p role="alert">{data.error}</p> : <Results data={data} />}
      </>}
    </dialog>
  </>;
}
