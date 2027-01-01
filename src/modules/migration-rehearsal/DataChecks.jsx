import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import TextSource from '../../components/TextSource.jsx';
import { downloadTextFile } from '../../core/download.js';
import { checkSamples, dataChecks } from '../../core/rehearsal/dataChecks.js';

export default function DataChecks({ film, initial, onClose }) {
  const ref = useRef(null);
  const [index, setIndex] = useState(initial), [text, setText] = useState(''), [results, setResults] = useState(null), [error, setError] = useState('');
  const { rules, notes } = useMemo(() => dataChecks(film, index), [film, index]);
  const reset = (value) => { setText(value); setResults(null); setError(''); };
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function inspect() {
    try { setResults(checkSamples(rules, text)); } catch (err) { setError(err.message); }
  }
  return <dialog className="rk-source-dialog" aria-label="Migration data checks" ref={ref} onCancel={onClose}>
    <div className="grid grid-cols-1 gap-3 text-xs wrap-anywhere">
      <header className="flex items-center justify-between"><h2 className="text-base font-semibold">Migration data checks</h2>
        <button type="button" aria-label="Close data checks" className="rk-ws-icon-btn" onClick={onClose}><X size={16} /></button>
      </header>
      <label>Check migration<select className="rk-ws-input mt-1" value={index} onChange={(e) => { setIndex(Number(e.target.value)); reset(''); }}>
        {film.scenes.map(({ title }, i) => <option key={i} value={i}>{i + 1}. {title}</option>)}
      </select></label>
      <p>Review existing rows before migration. Checks use original names. No SQL runs here. Backfills, defaults, custom conversions and complex constraints require separate review.</p>
      {notes.map((note) => <p key={note}>{note}</p>)}
      {!rules.length ? <p role="status">No supported data changes detected for existing tables. Choose another migration to check.</p> : <>
        <p>Optional local JSON up to 500 KB. Include parent rows for references. Missing fields count as unknown. Incomplete samples can give false orphan warnings.</p>
        <TextSource title="Table samples" placeholder='{"customers":[{"id":1,"email":null}]}' accept=".json" value={text} onChange={reset} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rk-ws-btn rk-cta" disabled={!text.trim()} onClick={inspect}>Check samples</button>
          <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('preflight.sql', rules.map((r) => r.sql).join('\n\n'), 'text/plain')}>Export validation SQL</button>
        </div>
        {error && <p role="alert" className="text-[var(--err-text)]">{error}</p>}
        {rules.map((rule, i) => {
          const data = results?.[i];
          return <section key={i} className="rounded-md border border-[var(--border-subtle)] p-3">
            <b>{rule.label} · {rule.kind} {rule.limit ? '(max ' + rule.limit + ')' : rule.type || ''}</b>
            {rule.parent && <p>References {rule.parent}.{rule.key}</p>}
            {results && (data ? <p className="mt-1">{data.affected} of {data.total} flagged · {data.unknown} unknown</p> : <p>Provide rows for {rule.table}{rule.parent && ' and ' + rule.parent}.</p>)}
            {data?.affected > 0 && <details className="my-1"><summary className="cursor-pointer">Preview affected rows (up to 10)</summary>
              {data.examples.map(({ number, values }) => <p key={number}>Row {number} · {rule.kind === 'Needs backfill' ? 'Check the backfill' : JSON.stringify(values)}</p>)}
            </details>}
            <pre className="mt-2 whitespace-pre-wrap rounded bg-[var(--bg-panel)] p-2">{rule.sql}</pre>
          </section>;
        })}
        <p>Use PostgreSQL 16+ for conversion queries. Sample checks approximate common input formats and cannot prove a migration will succeed.</p>
      </>}
    </div>
  </dialog>;
}
