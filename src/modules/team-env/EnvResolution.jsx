import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSharedTrace } from '../../context/FollowContext.js';
import { downloadTextFile } from '../../core/download.js';
import { envSources, frameworks, resolveEnvironment, stages } from '../../core/envResolution.js';

const filters = { all: 'All keys', overridden: 'Overridden', client: 'Client exposed', risk: 'Sensitive name', missing: 'Missing or empty', unused: 'Possibly unused' };

function Inspector({ groups, compare }) {
  const { scan, open } = useSharedTrace();
  useEffect(() => { if (compare) open(); }, [compare, open]);
  const targets = compare ? scan?.targets : null;
  const [framework, setFramework] = useState('vite'), [mode, setMode] = useState('production');
  const [folder, setFolder] = useState(null), [flags, setFlags] = useState([[], [], []]);
  const [filter, setFilter] = useState('all'), [query, setQuery] = useState(''), [limit, setLimit] = useState(100);
  const sources = useMemo(() => envSources(groups), [groups]);
  const folders = useMemo(() => [...new Set(sources.map((f) => f.folder))].sort(), [sources]);
  const root = folder ?? folders[0];
  const files = useMemo(() => sources.filter((f) => f.folder === root), [sources, root]);
  const report = useMemo(() => resolveEnvironment(files, { framework, mode, flags, targets }), [files, framework, mode, flags, targets]);
  const rows = report.rows.filter((row) => (filter === 'all' || row[filter]) && row.key.toLowerCase().includes(query.trim().toLowerCase()));
  const setOrder = (index, next) => setFlags(flags.map((list, i) => i === index ? next : list));
  return <>
    <div className="flex flex-wrap gap-3">
      <label>Framework<select className="rk-ws-input" value={framework} onChange={(e) => setFramework(e.target.value)}>
        {Object.entries(frameworks).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {folders.length > 1 && <label>Environment folder<select className="rk-ws-input" value={root} onChange={(e) => { setFolder(e.target.value); setFlags([[], [], []]); }}>
        {folders.map((f) => <option key={f} value={f}>{f || 'Project root'}</option>)}
      </select></label>}
      {framework === 'vite' && <label>Build mode<select className="rk-ws-input" value={mode} onChange={(e) => setMode(e.target.value)}>
        {[...new Set(['production', 'development', ...files.map((f) => /^\.env\.(?!local$)([\w-]+)(?:\.local)?$/.exec(f.name)?.[1]).filter(Boolean)])].map((m) => <option key={m}>{m}</option>)}
      </select></label>}
    </div>
    <p>Lowest to highest priority. Only matching files are used. Existing process variables take priority and are outside this preview. Values are hidden and variable expansion is skipped.</p>
    <p>{framework === 'node' ? 'Add --env-file flags in command order. Node loads no files by default.' : framework === 'vite'
      ? 'Only VITE_ keys are public by default. Production shows the build inputs because a deployed bundle keeps its build values.'
      : 'NEXT_PUBLIC_ keys can reach the browser. They keep build values in production.'}</p>
    <div className="rk-resolve-grid">{report.orders.map((order, i) =>
      <section key={i}>
        <strong>{stages[i]}</strong>
        {order.map((file, n) => <div key={file} className={files.some((f) => f.name === file) ? '' : 'opacity-60'}>
          {n + 1}. {file} {!files.some((f) => f.name === file) && '(absent)'}
          {framework === 'node' && <button type="button" className="rk-ws-icon-btn" aria-label={'Remove ' + stages[i] + ' ' + file}
            onClick={() => setOrder(i, order.filter((f) => f !== file))}><X size={13} /></button>}
        </div>)}
        {framework === 'node' && <select className="rk-ws-input" aria-label={stages[i] + ' env file'} value="" onChange={(e) => setOrder(i, [...order, e.target.value])}>
          <option value="" disabled>Add --env-file</option>
          {[...new Set(files.map((f) => f.name))].filter((f) => !order.includes(f)).map((f) => <option key={f}>{f}</option>)}
        </select>}
      </section>)}</div>
    <p>{targets ? 'References cover the open project. Dynamic reads and deployment settings may change the result.' :
      compare ? scan?.error || 'Looking for references…' : 'Open a project and use its files to check for missing and possibly unused keys.'}</p>
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" className="rk-ws-input" aria-label="Find environment key" value={query} placeholder="Find a key" onChange={(e) => setQuery(e.target.value)} />
      <select className="rk-ws-input" aria-label="Resolution filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
        {Object.entries(filters).map(([id, text]) => <option key={id} value={id} disabled={!targets && ['unused', 'missing'].includes(id)}>
          {text} ({id === 'all' ? report.rows.length : report.rows.filter((r) => r[id]).length})
        </option>)}
      </select>
      <button className="rk-dna-button" type="button" onClick={() => downloadTextFile('environment-sources.json', JSON.stringify({ folder: root, stages, ...report }, null, 2), 'application/json')}>Export sources</button>
    </div>
    {!rows.length && <p>No keys match.</p>}
    {rows.slice(0, limit).map(({ key, used, risk, client, unused, supplied, chains }) =>
      <article key={key} aria-label={key} className="border-t border-[var(--border-subtle)] pt-2">
        <strong>{key}</strong> {used > 0 && ' · Read in ' + used + (used === 1 ? ' file' : ' files')}
        {unused && ' · Possibly unused'}
        {client && <span className={risk ? 'text-[var(--err-text)]' : 'text-[var(--warn-text)]'}> · {risk ? 'Review sensitive client key' : 'Client exposed'}</span>}
        <div className="rk-resolve-grid">{chains.map((chain, i) => {
          const last = chain.at(-1);
          return <div key={i}><small>{stages[i]}</small>
            <div className={used && !supplied && (!last || last.empty) ? 'text-[var(--err-text)]' : ''}>
              {last ? last.file + ':' + last.line + (last.empty ? ' · Empty' : '') : supplied ? 'Framework default' : used ? 'Missing' : 'Not loaded'}
            </div>
            {chain.length > 1 && <details><summary>Overrides {chain.length - 1}</summary>
              {chain.slice(0, -1).reverse().map((s, j) => <div key={j}>{s.file}:{s.line}</div>)}</details>}
          </div>;
        })}</div>
      </article>)}
    {rows.length > limit && <button className="rk-dna-button" onClick={() => setLimit(limit + 100)}>Show more keys</button>}
  </>;
}

export default function EnvResolution({ groups, compare }) {
  const dialog = useRef(null);
  const [shown, setShown] = useState(false);
  return <>
    <button className="rk-dna-button" type="button" onClick={() => { setShown(true); dialog.current.showModal(); }}>Resolution inspector</button>
    <dialog ref={dialog} aria-label="Environment resolution" className="rk-source-dialog rk-resolve" onClose={() => setShown(false)}>
      <header className="flex items-center justify-between"><h2 className="text-base font-semibold">Environment resolution</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close resolution" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      {shown && <Inspector groups={groups} compare={compare} />}
    </dialog>
  </>;
}
