import { ArrowRightLeft, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { downloadTextFile } from '../../core/download.js';
import { compareSchemas, driftPreview, schemaDraft, schemaReport } from '../../core/schemaComparison.js';
import './schema-comparison.css';

function Differences({ before, after, impact, preview }) {
  const [filter, setFilter] = useState('Differences'), [search, setSearch] = useState(''), [limit, setLimit] = useState(100);
  const rows = useMemo(() => compareSchemas(before, after), [before, after]);
  const draft = useMemo(() => before.engine === 'PostgreSQL' && schemaDraft(before, rows), [before, rows]);
  const matches = (row, name) => name === 'Differences' ? row.status !== 'Matched' : row.status === name;
  const shown = rows.filter((row) => matches(row, filter) && row.path.toLowerCase().includes(search.trim().toLowerCase()));
  const mongo = before.engine === 'MongoDB';
  return <>
    <div className="rk-schema-row">
      <b>{before.label} → {after.label}</b>
      <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('schema-differences.json', schemaReport(before, after, rows), 'application/json')}>Export differences</button>
    </div>
    {[...new Set([...before.warnings, ...after.warnings])].map((text) => <p key={text} role="status">{text}</p>)}
    <div className="rk-schema-row">
      {['Differences', 'Added', 'Missing', 'Changed', 'Matched'].map((name) =>
        <button type="button" key={name} aria-pressed={filter === name} className="rk-dna-button" onClick={() => { setFilter(name); setLimit(100); }}>
          {name} ({rows.filter((row) => matches(row, name)).length})
        </button>)}
      <input type="search" className="rk-ws-input" aria-label="Filter schema comparison" placeholder="Search names" value={search} onChange={(event) => setSearch(event.target.value)} />
    </div>
    <div className="rk-scroll">
      <table><thead><tr><th>Object</th><th>Pinned</th><th>Current</th><th>Change</th></tr></thead>
        <tbody>{shown.slice(0, limit).map(({ id, kind, path, status, before: a, after: b }) => {
          const item = b || a;
          return <tr key={id}><td><small>{kind}</small><span>{path}</span>
            {kind === 'Column' && impact && <button type="button" className="rk-dna-button" onClick={() => impact(item.table, item)}>See what uses it</button>}
          </td><td>{a?.value || '—'}</td><td>{b?.value || '—'}</td><td data-change={status}>{status}</td></tr>;
        })}</tbody>
      </table>
      {!shown.length && <p>No {filter === 'Differences' ? 'differences' : 'objects'} in this view.</p>}
      {limit < shown.length && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 100)}>Show more</button>}
    </div>
    {draft && <details>
      <summary>Migration SQL · pinned to current</summary>
      <p>Draft for all supported changes, regardless of filters. Check existing values, casts and nulls first. Drops, renames, indexes, keys and complex definitions need manual review.</p>
      <pre className="rk-scroll">{draft}</pre>
      <div className="rk-schema-row">
        <button type="button" className="rk-cta rk-ws-btn" onClick={() => preview(driftPreview(before, draft))}>Open in Migration Rehearsal</button>
        <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('draft.sql', draft)}>Download draft SQL</button>
      </div>
    </details>}
    {!draft && !mongo && rows.some((r) => r.status !== 'Matched') && <p>No automatic draft for these changes. Review them manually.</p>}
  </>;
}

function Review({ snapshot, baseline, pin, close, onImpact }) {
  const open = useOpenSuite(), dialog = useRef(null);
  const [name, setName] = useState(snapshot.label);
  useEffect(() => { dialog.current.showModal(); }, []);
  const mongo = snapshot.engine === 'MongoDB';
  return (
    <dialog className="rk-source-dialog rk-schema-diff" ref={dialog} aria-label="Compare schemas" onCancel={close}>
      <div className="rk-schema-row"><h2>Compare schemas · {snapshot.engine}</h2>
        <button type="button" aria-label="Close comparison" className="rk-ws-icon-btn" onClick={close}><X /></button>
      </div>
      <p>Pin the diagram or collection, then open another source and compare. Only schema metadata stays in this tab.</p>
      <p>{mongo ? 'Compare observed types and the proportion of documents containing each field. Missing means absent from this sample.'
        : 'Checks columns, key relationships, named checks and simple indexes. Default values, check expressions and index order options are excluded. No SQL runs.'}</p>
      <div className="rk-schema-row">
        <label>Snapshot name <input className="rk-ws-input" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <button type="button" className="rk-dna-button" onClick={() => { pin({ ...snapshot, label: name.trim() || snapshot.label }); close(); }}>
          {baseline ? 'Replace pinned schema' : 'Pin schema'}
        </button>
        {baseline && <button type="button" className="rk-dna-button" onClick={() => pin(null)}>Clear pinned schema</button>}
      </div>
      {baseline && <Differences before={baseline} after={{ ...snapshot, label: name.trim() || snapshot.label }} impact={onImpact && ((table, col) => { close(); onImpact(table, col); })}
        preview={(focus) => { close(); open('rehearsal', focus); }} />}
    </dialog>
  );
}

export default function SchemaComparison({ capture, pinned, onPin, onImpact }) {
  const [snapshot, setSnapshot] = useState(null), [local, setLocal] = useState(null);
  return <>
    <button type="button" className="rk-dna-button inline-flex items-center gap-1.5" onClick={() => setSnapshot(capture())}><ArrowRightLeft size={14} />Compare schemas</button>
    {snapshot && <Review snapshot={snapshot} baseline={onPin ? pinned : local} pin={onPin || setLocal} onImpact={onImpact} close={() => setSnapshot(null)} />}
  </>;
}
