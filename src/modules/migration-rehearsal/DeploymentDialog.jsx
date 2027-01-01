import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadTextFile } from '../../core/download.js';
import { deploymentInputs, deploymentReport } from '../../core/rehearsal/deployment.js';

export default function DeploymentDialog({ film, usage, initial, onClose }) {
  const ref = useRef(null);
  const [index, setIndex] = useState(initial), [edits, setEdits] = useState({});
  const suggested = useMemo(() => deploymentInputs(film, index, usage), [film, index, usage]);
  const inputs = edits[index] || suggested;
  const result = useMemo(() => deploymentReport(film, index, inputs), [film, index, inputs]);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog className="rk-rollback rk-deploy" ref={ref} aria-label="Deployment compatibility" onCancel={onClose}>
    <header><h2>Deployment compatibility</h2>
      <button type="button" className="rk-ws-icon-btn" aria-label="Close compatibility" onClick={onClose}><X /></button>
    </header>
    <label>Migration to check
      <select className="rk-ws-input w-full" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
        {film.scenes.map((scene, i) => <option value={i} key={i}>{i + 1}. {scene.title}</option>)}
      </select>
    </label>
    <p>Suggested requirements come from schema changes and detected references. Edit them to match each release. Use one <code>table.column</code> or <code>schema.table.column</code> per line. <code>table.*</code> checks table existence only. Add writes as <code>INSERT customers(name, phone)</code>.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {['old', 'next'].map((key) => <label key={key}>{key === 'old' ? 'Old app requirements' : 'New app requirements'}
        <textarea rows={5} spellCheck={false} value={inputs[key]} onChange={(e) => setEdits({ ...edits, [index]: { ...inputs, [key]: e.target.value } })} />
      </label>)}
    </div>
    <header>
      <button className="rk-dna-button" type="button" onClick={() => setEdits({ ...edits, [index]: null })}>Restore suggestions</button>
      <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('deployment-check.json', JSON.stringify(result, null, 2), 'application/json')}>Export checks</button>
    </header>
    <b role="status">{result.advice}</b>
    {result.notes.map((note, i) => <p data-tone="warn" key={i}>{note}</p>)}
    <div className="grid gap-2 sm:grid-cols-2">{result.checks.map(({ app, schema, status, issues }) =>
      <section className="rounded-lg bg-[var(--bg-panel)] p-3" key={app + schema} aria-label={app + ' app ' + schema.toLowerCase()}>
        <h3>{app} app · {schema} migration</h3>
        <b data-tone={status === 'Blocked' ? 'stop' : status === 'Fits' ? 'good' : 'warn'}>{status}</b>
        <ul>{issues.slice(0, 25).map((issue) => <li key={issue}>{issue}</li>)}</ul>
        {issues.length > 25 && <p>Export for {issues.length - 25} more.</p>}
      </section>)}</div>
    {!!suggested.files.length && <details><summary>Files referencing affected tables ({suggested.files.length})</summary><ul>{suggested.files.map((file) => <li key={file}>{file}</li>)}</ul></details>}
    <p>Checks the listed names and inserts only. Test actual reads, writes, data and permissions separately. Edits last until this dialog closes.</p>
  </dialog>;
}
