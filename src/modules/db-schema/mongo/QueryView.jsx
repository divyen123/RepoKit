import { ArrowDownToLine, ListFilter, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import JsonEditor from '../../../components/JsonEditor.jsx';
import { downloadTextFile } from '../../../core/download.js';
import { CopyDocument, DocumentView, Pager } from './Documents.jsx';

function QueryResults({ rows }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(rows.length / 5);
  return (
    <>
      <div className="mg-line mg-tools">
        <h3 role="status">{rows.length} {rows.length === 1 ? 'result' : 'results'}</h3>
        {pages > 1 && <Pager index={page} total={pages} name="results page" onChange={setPage} />}
        {!!rows.length && (
          <button type="button" className="rk-ws-icon-btn ml-auto" title="Download results" aria-label="Download results"
            onClick={() => downloadTextFile('repokit-results.json', JSON.stringify(rows, null, 2), 'application/json')}><ArrowDownToLine size={16} /></button>
        )}
      </div>
      {!rows.length && <p className="mg-empty">No results. Try removing a condition.</p>}
      {rows.slice(page * 5, page * 5 + 5).map((row, i) => (
        <div key={page * 5 + i} className="mg-result"><CopyDocument value={row} /><DocumentView value={row} /></div>
      ))}
    </>
  );
}

const pretty = (value) => JSON.stringify(value, null, 2);

export default function QueryView({ documents, field, preview, usePreview, setUsePreview }) {
  const [mode, setMode] = useState('filter');
  const [filter, setFilter] = useState(() => ({
    text: field ? pretty({ [field.path]: field.sample?.length > 500 ? { $exists: true } : field.sample ?? { $exists: true } }) : '{}',
    sort: '', projection: '', limit: '',
  }));
  const [pipeline, setPipeline] = useState(() => pretty([
    { $group: { _id: field ? '$' + field.path : null, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]));
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const job = useRef(null);
  const find = mode === 'filter';
  const draft = find ? filter : pipeline;
  const source = usePreview && preview ? preview : documents;
  const current = result?.draft === draft && result.source === source ? result : null;
  const change = (key, value) => setFilter((prev) => ({ ...prev, [key]: value }));

  useEffect(() => () => job.current?.(), []);

  function run() {
    job.current?.();
    setResult(null);
    setPending(true);
    const finish = (data) => {
      job.current?.();
      setPending(false);
      setResult({ ...data, draft, source });
    };
    try {
      const worker = new Worker(new URL('../../../core/mongo/query.worker.js', import.meta.url), { type: 'module' });
      const timer = setTimeout(() => finish({ error: 'Query timed out. Simplify the filter or use fewer documents.' }), 6000);
      job.current = () => { clearTimeout(timer); worker.terminate(); job.current = null; };
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = () => finish({ error: 'Could not load the local query engine. Try again.' });
      worker.postMessage({
        documents: source === documents ? documents : preview.rows.map(({ after }) => after),
        request: find ? { ...filter, mode } : { text: pipeline, mode },
      });
    } catch {
      finish({ error: 'This browser could not start the query engine.' });
    }
  }

  return (
    <div className="mg-split mg-query">
      <section className="mg-builder">
        <div className="mg-line">
          <div className="rk-dna-segment" role="group" aria-label="Query type">
            <button type="button" aria-pressed={find} onClick={() => setMode('filter')}>Find</button>
            <button type="button" aria-pressed={!find} onClick={() => setMode('pipeline')}>Aggregate</button>
          </div>
          {preview && (
            <div className="rk-dna-segment ml-auto" role="group" aria-label="Query data">
              <button type="button" aria-pressed={!usePreview} onClick={() => setUsePreview(false)}>Original</button>
              <button type="button" aria-pressed={usePreview} onClick={() => setUsePreview(true)}>Preview</button>
            </div>
          )}
        </div>
        <div className="mg-line">
          <h3>{find ? 'Filter' : 'Pipeline'}</h3>
          {find && <button type="button" className="mg-link ml-auto" onClick={() => setFilter({ text: '{}', sort: '', projection: '', limit: '' })}>Find all</button>}
        </div>
        <div className="mg-editor">
          <JsonEditor value={find ? filter.text : pipeline} ariaLabel={find ? 'MongoDB filter' : 'Aggregation pipeline'}
            onChange={find ? (value) => change('text', value) : setPipeline} onRun={run} />
        </div>
        {find && (
          <div className="mg-options">
            <label>Sort<input className="mg-input" placeholder='{"_id": -1}' value={filter.sort} onChange={(e) => change('sort', e.target.value)} /></label>
            <label>Projection<input className="mg-input" placeholder='{"name": 1}' value={filter.projection} onChange={(e) => change('projection', e.target.value)} /></label>
            <label>Limit<input className="mg-input" type="number" min="1" placeholder="All" value={filter.limit} onChange={(e) => change('limit', e.target.value)} /></label>
          </div>
        )}
        <div className="mg-line">
          <span>Ctrl / ⌘ + Enter</span>
          <button type="button" className="rk-cta rk-ws-btn ml-auto" disabled={pending} onClick={run}><Play size={14} />{pending ? 'Running…' : 'Run query'}</button>
        </div>
        <details className="mg-help">
          <summary>Supported queries</summary>
          <p>Use JSON with double quotes. Match exact values, dotted paths, comparisons, $and, $or, $nor, $not, $in, $nin, $exists, $type, $size, $all and $elemMatch.</p>
          <p>Combine $match, $sort, $skip, $limit, $project (include or exclude), $count and $group with $sum, $avg, $min or $max. Group by one field or null.</p>
        </details>
      </section>
      <section className="mg-inspector" aria-label="Query results">
        {current?.rows ? <QueryResults rows={current.rows} /> : current?.error ? <p role="alert">{current.error}</p> :
          <div className="mg-empty"><ListFilter size={24} /><h3>{pending ? 'Running query…' : 'Query results'}</h3>
            <p>{pending ? 'Working in your browser.' : `Run the query to test it against ${usePreview && preview ? 'the migration preview' : 'the original documents'}.`}</p>
          </div>}
      </section>
    </div>
  );
}
