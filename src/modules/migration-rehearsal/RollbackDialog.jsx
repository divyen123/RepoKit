import { RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { rollbackDraft, simulateRollback } from '../../core/rehearsal/rollback.js';
import { describeChanges, plainText } from '../../core/rehearsal/words.js';

function Findings({ title, items, tone }) {
  if (!items.length) return null;
  return (
    <section data-tone={tone}>
      <h4>{title} · {items.length}</h4>
      <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </section>
  );
}

function Outcome({ result }) {
  const { status, counts, forward, reverse, differences, errors, risks, warnings } = result;
  return (
    <div className="rk-rollback-outcome">
      <h3 role="status" data-tone={errors.length || differences.length ? 'stop' : risks.length || warnings.length ? 'warn' : 'good'}>{status}</h3>
      <ol>{counts.map(({ tables, columns }, i) => (
        <li key={i}><b>{['Before', 'Migrated', 'Rolled back'][i]}</b>{tables} tables · {columns} columns</li>
      ))}</ol>
      <Findings title="SQL problems" items={errors} tone="stop" />
      <Findings title="Schema differences" items={differences} tone="stop" />
      <Findings title="Potential data loss" items={risks} tone="warn" />
      <Findings title="Check manually" items={warnings} tone="warn" />
      <details>
        <summary>Review simulated steps</summary>
        <Findings title="Migration" items={forward.map((step) => plainText(describeChanges([step])))} />
        <Findings title="Rollback" items={reverse.map((step) => plainText(describeChanges([step])))} />
      </details>
    </div>
  );
}

export default function RollbackDialog({ film, initial, onClose }) {
  const dialog = useRef(null);
  const [index, setIndex] = useState(initial);
  const [edits, setEdits] = useState({});
  const [result, setResult] = useState(null);
  const scene = film.scenes[index];
  const draft = useMemo(() => rollbackDraft(film, scene), [film, scene]);
  const sql = edits[index] ?? draft.sql;
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog ref={dialog} className="rk-rollback" aria-label="Rollback simulation" onCancel={onClose}>
      <header>
        <h2>Rollback simulation</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close rollback simulation" onClick={onClose}><X /></button>
      </header>
      <p>Compare the schema before one migration with the result of undoing it. Later migrations are excluded. No SQL is executed.</p>
      <div className="rk-rollback-select">
        <b>Migration</b>
        <GlideSelect ariaLabel="Migration to roll back" options={film.scenes.map((s) => ({ value: String(s.index), label: s.name || s.title }))}
          value={String(index)} menuWidth={236} onChange={(value) => { setIndex(Number(value)); setResult(null); }} />
      </div>
      <details key={index}><summary>View migration SQL</summary><pre>{scene.sql}</pre></details>
      <label>Rollback SQL
        <textarea rows={5} value={sql} autoComplete="off" spellCheck={false} placeholder="Paste the SQL that undoes this migration"
          onChange={(event) => { setEdits({ ...edits, [index]: event.target.value }); setResult(null); }} />
      </label>
      <p>{sql !== draft.sql ? 'Edited in this dialog.' : draft.path ? `From ${draft.path}` : draft.sql ? 'Suggested inverse. Check the SQL before using it.' : 'No complete inverse found. Supply your own rollback SQL.'}</p>
      <div className="rk-rollback-select">
        <button type="button" className="rk-cta rk-ws-btn" disabled={!sql.trim()} onClick={() => setResult(simulateRollback(film, scene, sql))}><RotateCcw />Simulate rollback</button>
        {sql !== draft.sql && <button type="button" className="rk-dna-button" onClick={() => { setEdits({ ...edits, [index]: undefined }); setResult(null); }}>Reset SQL</button>}
      </div>
      {result && <Outcome result={result} />}
      <p>Checks modeled tables, columns and references. Verify data, indexes, triggers and unsupported SQL separately.</p>
    </dialog>
  );
}
