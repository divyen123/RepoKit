import { Pin, PinOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { compareResults, resultKeys } from '../../core/compareResults.js';
import './result-comparison.css';

function Values({ label, row, fields }) {
  return (
    <div>
      <strong>{label}</strong>
      {!row ? <p>Absent</p> : fields ? fields.map((name) => (
        <div key={name}><b>{name}</b><pre>{Object.hasOwn(row, name) ? JSON.stringify(row[name], null, 2) : 'Missing field'}</pre></div>
      )) : <pre>{JSON.stringify(row, null, 2)}</pre>}
    </div>
  );
}

function Differences({ pinned, current, preferred }) {
  const [chosen, setChosen] = useState(null);
  const [filter, setFilter] = useState('all');
  const [index, setIndex] = useState(0);
  const keys = useMemo(() => resultKeys(pinned.rows, current.rows), [pinned, current]);
  const key = chosen ?? (keys.includes(preferred) ? preferred : '');
  const { changes, same } = useMemo(() => compareResults(pinned.rows, current.rows, key), [pinned, current, key]);
  const visible = filter === 'all' ? changes : changes.filter((change) => change.kind === filter);
  const item = visible[index];
  const reset = (name) => { setFilter(name); setIndex(0); };

  return (
    <>
      <div className="rk-qc-bar">
        Match by
        <GlideSelect ariaLabel="Match results by" value={key} size="sm" onChange={(next) => { setChosen(next); reset('all'); }}
          options={[{ value: '', label: 'Whole row' }, ...keys.map((value) => ({ value, label: value }))]} />
        <span>{same} unchanged</span>
      </div>
      {!key && <p>Matching whole rows, ignoring order. {keys.length ? 'Choose a unique field to identify edits.' : 'No shared unique field was found.'}</p>}
      {(pinned.truncated || current.truncated) && <p>Partial results. Only returned rows are compared.</p>}
      <div className="rk-qc-bar" role="group" aria-label="Result changes">
        {['added', 'removed', 'changed'].map((name) => {
          const count = changes.filter(({ kind }) => kind === name).length;
          return <button type="button" key={name} disabled={!count} data-kind={name} aria-pressed={filter === name}
            onClick={() => reset(filter === name ? 'all' : name)}>{count} {name}</button>;
        })}
      </div>
      {!item ? <p>No differences in the returned rows.</p> : (
        <>
          <div className="rk-qc-bar">
            <strong data-kind={item.kind}>{item.kind}</strong>
            {key && <code>{key} = {JSON.stringify((item.after || item.before)[key])}</code>}
            {visible.length > 1 && <>
              <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>Previous</button>
              <span>{index + 1} / {visible.length}</span>
              <button type="button" disabled={index + 1 === visible.length} onClick={() => setIndex(index + 1)}>Next</button>
            </>}
          </div>
          <div className="rk-qc-pair">
            <Values label={pinned.label ? `Pinned · ${pinned.label}` : 'Pinned'} row={item.before} fields={item.fields} />
            <Values label={current.label ? `Current · ${current.label}` : 'Current'} row={item.after} fields={item.fields} />
          </div>
        </>
      )}
    </>
  );
}

export default function ResultComparison({ current, pinned, onPin, preferred = 'id', className = '' }) {
  if (!pinned && !current?.rows) return null;
  const comparing = current?.rows && pinned && current !== pinned;
  return (
    <section className={`rk-qc ${className}`} aria-label="Result comparison">
      <div className="rk-qc-bar">
        {!pinned ? <button type="button" onClick={() => onPin(current)}><Pin size={14} />Pin results</button> : <>
          <strong>Pinned · {pinned.rows.length} {pinned.rows.length === 1 ? 'row' : 'rows'}</strong>
          {comparing && <button type="button" onClick={() => onPin(current)}>Replace pin</button>}
          <button type="button" onClick={() => onPin(null)}><PinOff size={14} />Unpin</button>
        </>}
        {!comparing && <span>{pinned ? 'Run another query to compare.' : 'Compare with the next query.'}</span>}
      </div>
      {comparing && <Differences pinned={pinned} current={current} preferred={preferred} />}
    </section>
  );
}
