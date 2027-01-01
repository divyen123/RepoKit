import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSharedTrace } from '../context/FollowContext.js';
import { compareContracts, contractReport } from '../core/impact/contracts.js';
import { downloadTextFile } from '../core/download.js';
import Source from './TextSource.jsx';

function Inventory({ rows, onTrace }) {
  const [text, setText] = useState(''), [limit, setLimit] = useState(40);
  const matches = rows.filter(({ name }) => name.toLowerCase().includes(text.toLowerCase()));
  return <section className="grid gap-2" aria-label="Project endpoints">
    <h3 className="font-semibold">Project endpoints ({rows.length})</h3>
    {!rows.length ? <p>No matching routes or typed requests found.</p> : <>
      <input className="rk-ws-input w-full" type="search" aria-label="Filter endpoints" placeholder="Find an endpoint" value={text} onChange={(e) => setText(e.target.value)} />
      {matches.slice(0, limit).map(({ name, handlers, consumers, screens }) => <details key={name} className="rounded-lg border border-[var(--border-subtle)] p-2">
        <summary className="cursor-pointer"><b>{name}</b> · {handlers.length ? 'Route' : 'Request only'} · {consumers.length} calls · {screens.length} screens</summary>
        {[...handlers, ...consumers].map(({ path, line }, i) => <p key={i} className="my-1">
          {i < handlers.length ? 'Handler' : 'Caller'} · <button className="text-[var(--accent-text)] underline" type="button" onClick={() => onTrace(path)}>{path}:{line}</button>
        </p>)}
        {screens.map((path) => <p key={path}>Screen · {path}</p>)}
      </details>)}
      {matches.length > limit && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 40)}>More endpoints</button>}
    </>}
  </section>;
}

function Explorer({ ready, onTrace, dialog }) {
  const { trace, endpoints, scan } = useSharedTrace();
  const [before, setBefore] = useState(''), [after, setAfter] = useState(''), [diff, setDiff] = useState(null);
  const [limit, setLimit] = useState(60);
  useEffect(() => {
    if (ready && !endpoints && !scan?.error) trace('endpoints', { kind: 'endpoints' });
  }, [trace, ready, endpoints, scan?.error]);
  const report = useMemo(() => diff?.changes && contractReport(diff, endpoints?.endpoints || []), [diff, endpoints]);
  const screens = useMemo(() => new Map(endpoints?.endpoints?.map((row) => [row.name, row.screens])), [endpoints]);
  const pending = ready && !endpoints && !scan?.error;
  return <div className="grid grid-cols-1 gap-3 text-xs wrap-anywhere">
    <header className="flex items-center justify-between"><h2 className="text-base font-semibold">API contracts</h2>
      <button type="button" className="rk-ws-icon-btn" aria-label="Close contracts" onClick={() => dialog.current.close()}><X size={16} /></button>
    </header>
    <p>Compare OpenAPI 3.0 or 3.1 JSON locally, up to 500 KB each. Checks paths, parameters, JSON bodies and successful responses. Only local references are resolved.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <Source title="Before API" accept=".json" placeholder="Paste previous specification" value={before} onChange={(s) => { setDiff(null); setBefore(s); }} />
      <Source title="After API" accept=".json" placeholder="Paste proposed specification" value={after} onChange={(s) => { setDiff(null); setAfter(s); }} />
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="rk-ws-btn rk-cta" onClick={() => { setLimit(60); setDiff(compareContracts(before, after)); }}>Compare APIs</button>
      {report && <button type="button" className="rk-dna-button" disabled={pending} onClick={() => downloadTextFile('api-impact.json', JSON.stringify(report, null, 2), 'application/json')}>Export API report</button>}
    </div>
    {diff?.error && <p role="alert" className="text-[var(--err-text)]">{diff.error}</p>}
    {report && <>
      <strong>{report.changes.length} potential breaking changes · {report.before} → {report.after} operations</strong>
      {report.notes.map((note) => <p key={note} className="text-[var(--warn-text)]">{note}</p>)}
      <div className="max-h-60 overflow-auto">
        {report.changes.slice(0, limit).map(({ name, field, reason, locations }, i) => {
          const affected = [...new Set(locations.flatMap((key) => screens.get(key) || []))];
          return <article key={i} className="border-t border-[var(--border-subtle)] py-2">
            <b>{name}</b> · {field} <span className="text-[var(--warn-text)]">{reason}</span>
            <p>{affected.length ? 'Review ' + affected.join(', ') : locations.length ? 'Check callers in project endpoints' : 'No matching project endpoint found'}</p>
          </article>;
        })}
        {limit < report.changes.length && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 60)}>More changes</button>}
      </div>
    </>}
    <p>Possible consumers are linked by method, path and imports. Check field usage manually. Dynamic URLs, external clients and other schema constraints may be missed.</p>
    {endpoints?.endpoints ? <Inventory rows={endpoints.endpoints} onTrace={onTrace} /> :
      <p role="status">{pending ? 'Tracing project endpoints…' : 'Project endpoints unavailable. Open a project to trace consumers.'}</p>}
  </div>;
}

export default function ApiContracts({ ready, onTrace }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="rk-dna-button" onClick={() => { setOpen(true); dialog.current.showModal(); }}>API contracts</button>
    <dialog className="rk-source-dialog" aria-label="API contracts" ref={dialog} onClose={() => setOpen(false)}>
      {open && <Explorer ready={ready} dialog={dialog} onTrace={(path) => { dialog.current.close(); onTrace(path); }} />}
    </dialog>
  </>;
}
