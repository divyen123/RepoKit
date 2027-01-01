import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import TextSource from '../../components/TextSource.jsx';
import { useSaas } from '../../context/useSaas.js';
import { downloadTextFile } from '../../core/download.js';
import { comparePlans, parseQueryPlan } from '../../core/queryPlan.js';

const show = (value) => value == null ? '—' : value.toLocaleString('en', { maximumFractionDigits: 4 });

function Node({ node, depth = 0 }) {
  const stats = [['Rows', node.rows], ['Estimated', node.estimate], ['Removed', node.removed], ['Loops', node.loops],
    ['Docs examined', node.documents], ['Keys examined', node.keys], ['Cost', node.cost], ['ms', node.milliseconds]];
  return <details open={depth < 2} className="mt-2 min-w-0 border-l-2 border-[var(--border-strong)] pl-2" style={{ marginLeft: depth > 6 ? -6 : 0 }}>
    <summary className="cursor-pointer rounded-md bg-[var(--bg-panel)] p-2">
      <strong>{node.stage} {node.relation}</strong>
      {node.review && <span className="ml-2 text-[var(--warn-text)]">Review</span>}
      {node.index && <span> · {node.index}</span>}
      <span className="mt-1 block text-[var(--text-secondary)]">
        {stats.filter(([, value]) => value !== null).map(([label, value]) => label + ' ' + show(value)).join(' · ')}
      </span>
    </summary>
    {node.notes.map((note) => <p className="mt-1 text-[var(--text-secondary)]" key={note}>{note}</p>)}
    {!node.notes.length && <p className="mt-1 text-[var(--text-secondary)]">{node.children.length ? 'Processes the inputs below.' : 'No additional finding for this stage.'}</p>}
    {node.children.map((child, i) => <Node node={child} depth={depth + 1} key={i} />)}
  </details>;
}

function Plan({ title, plan }) {
  return <section aria-label={title + ' plan'} className="min-w-0">
    <b>{title} · {plan.count} stages</b>
    <p className="mt-1">Indexes · {plan.indexes.join(', ') || 'None named in this plan'}</p>
    {plan.cursor && <p>Showing only the cursor stage of this aggregation.</p>}
    <Node node={plan.tree} />
  </section>;
}

function Inspector({ engine }) {
  const [before, setBefore] = useState(''), [after, setAfter] = useState('');
  const [report, setReport] = useState(null), [error, setError] = useState('');
  const pg = engine === 'PostgreSQL';
  const update = (set) => (value) => { set(value); setReport(null); setError(''); };
  function analyze() {
    let side = 'First plan';
    try {
      const first = parseQueryPlan(before, engine);
      side = 'Second plan';
      const second = after.trim() ? parseQueryPlan(after, engine) : null;
      setReport({ first, second, comparison: second ? comparePlans(first, second) : null });
    } catch (err) { setError(side + ' · ' + err.message); }
  }
  const placeholder = pg ? 'Paste EXPLAIN (FORMAT JSON) output' : 'Paste explain JSON with queryPlanner or executionStats';
  return <>
    <p>Use JSON from {pg ? 'PostgreSQL EXPLAIN' : 'MongoDB explain'}. Add a second plan to compare the same query under similar conditions. Up to 500 KB each. Analysis stays in this browser and never runs queries.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <TextSource title="First plan" accept=".json,.txt" placeholder={placeholder} value={before} onChange={update(setBefore)} />
      <TextSource title="Second plan (optional)" accept=".json,.txt" placeholder={placeholder} value={after} onChange={update(setAfter)} />
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rk-cta rk-ws-btn" onClick={analyze}>Analyze plans</button>
      {report && <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('plan-review.json', JSON.stringify(report, null, 2), 'application/json')}>Export plan review</button>}
    </div>
    {error && <p role="alert" className="text-[var(--err-text)]">{error}</p>}
    {report && <>
      <table className="w-full text-left tabular-nums">
        <thead><tr><th>Metric</th><th>First</th>{report.second && <><th>Second</th><th>Change</th></>}</tr></thead>
        <tbody>{(report.comparison || Object.entries(report.first.metrics).map(([label, value]) => ({ label, before: value }))).map((row) => <tr key={row.label}>
          <td>{row.label}</td><td>{show(row.before)}</td>{report.second && <><td>{show(row.after)}</td><td>{row.change > 0 ? '+' : ''}{show(row.change)}</td></>}
        </tr>)}</tbody>
      </table>
      <p>{pg ? 'Planner cost is in relative units. Actual rows and stage times are averages per loop.' : 'Stage times are estimates. The tree uses execution stages when present, otherwise the winning plan.'} Missing measurements show as —. Stage times may overlap.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))]">
        <Plan title="First" plan={report.first} />
        {report.second && <Plan title="Second" plan={report.second} />}
      </div>
      <p>Expand stages for details. Highlights are review hints. Validate index ideas against the workload. Exports include stage, relation, index and field names.</p>
    </>}
  </>;
}

export default function QueryPlan({ engine }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const { activeProject, user } = useSaas();
  return <>
    <button type="button" className="rk-dna-button" onClick={() => { setOpen(true); dialog.current.showModal(); }}>Query plans</button>
    <dialog className="rk-source-dialog" aria-label="Query plans" ref={dialog} onClose={() => setOpen(false)}>
      <div className="grid grid-cols-1 gap-3 text-left text-xs wrap-anywhere">
        <header className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{engine} query plans</h2>
          <button type="button" aria-label="Close plans" className="rk-ws-icon-btn" onClick={() => dialog.current.close()}><X size={16} /></button>
        </header>
        {open && <Inspector engine={engine} key={[user?.id, activeProject?.id, activeProject?.role].join('/')} />}
      </div>
    </dialog>
  </>;
}
