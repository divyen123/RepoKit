import { ArrowRight, Download, FileCode, ScanEye } from 'lucide-react';
import { useId, useState } from 'react';
import GlideSelect from '../../../components/GlideSelect.jsx';
import { downloadTextFile } from '../../../core/download.js';
import { migrationScript, previewMigration } from '../../../core/mongo/migration.js';
import { DocumentView, Pager } from './Documents.jsx';

const actions = [
  { value: 'rename', label: 'Rename or move' }, { value: 'remove', label: 'Remove field' }, { value: 'convert', label: 'Convert type' },
];
const states = { changed: 'Changed', missing: 'Missing', conflict: 'Conflicts', unchanged: 'Unchanged' };

function Comparison({ name, preview, onQuery }) {
  const [filter, setFilter] = useState('all');
  const [index, setIndex] = useState(0);
  const { rows, counts, from, to, canExportScript } = preview;
  const selected = filter === 'all' ? rows : rows.filter((row) => row.status === filter);
  const row = selected[index];
  return (
    <>
      <div className="mg-counts" role="group" aria-label="Preview outcomes">
        {Object.entries({ all: 'All', ...states }).map(([key, label]) => (
          <button type="button" key={key} data-outcome={key} aria-pressed={key === filter} disabled={key !== 'all' && !counts[key]}
            onClick={() => { setFilter(key); setIndex(0); }}>{label} <b>{counts[key] ?? rows.length}</b></button>
        ))}
      </div>
      <div className="mg-line mg-preview-note">
        <h3>Document {row.index + 1}</h3>
        <span data-outcome={row.status}>{row.reason || 'Changed'}</span>
        <Pager index={index} total={selected.length} name="preview document" onChange={setIndex} />
      </div>
      <div className="mg-diff" key={row.index}>
        <section><h3>Before</h3><DocumentView value={row.before} highlight={from} tone={row.status === 'changed' ? 'before' : ''} /></section>
        <section><h3>After</h3><DocumentView value={row.after} highlight={to || from} tone={row.status === 'changed' ? 'after' : ''} /></section>
      </div>
      <div className="mg-line mg-exports">
        <button type="button" className="rk-dna-button" onClick={onQuery}>Query preview <ArrowRight size={14} /></button>
        <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('repokit-preview.json', JSON.stringify(rows.map((item) => item.after), null, 2), 'application/json')}>
          <Download size={14} />Download JSON
        </button>
        <button type="button" className="rk-dna-button" disabled={!canExportScript} onClick={() => downloadTextFile('repokit-migration.js', migrationScript(name, preview))}>
          <FileCode size={14} />Export mongosh script
        </button>
      </div>
      <p className="mg-footnote">The JSON includes every sampled document. {canExportScript
        ? 'The script contains sample data for changed documents. Review it before enabling writes.'
        : 'Script export requires changes and a unique string, number or ObjectId _id on each document.'}</p>
    </>
  );
}

export default function MigrationView({ collection, fields, initialField, preview, setPreview, onQuery }) {
  const fieldsId = useId();
  const available = fields.filter((field) => !field.inArray && field.path.split('.')[0] !== '_id');
  const [action, setAction] = useState('rename');
  const [field, setField] = useState(initialField || available[0]?.path || '');
  const [target, setTarget] = useState(field === 'name' ? 'profile.fullName' : '');
  const [type, setType] = useState('number');
  const [error, setError] = useState('');
  const [runId, setRunId] = useState(0);

  const change = (update) => (value) => {
    setPreview(null);
    setError('');
    update(value);
  };
  function run(event) {
    event.preventDefault();
    try {
      setPreview(previewMigration(collection.documents, { action, field, target, type }));
      setRunId(runId + 1);
      setError('');
    } catch (err) {
      setPreview(null);
      setError(err.message);
    }
  }

  return (
    <div className="mg-migration">
      <form className="mg-plan" onSubmit={run}>
        <div><span>Operation</span><GlideSelect options={actions} value={action} onChange={change(setAction)} ariaLabel="Migration operation" /></div>
        <label>Source field
          <input list={fieldsId} className="mg-input" value={field} onChange={(e) => change(setField)(e.target.value)} placeholder="name" />
          <datalist id={fieldsId}>{available.map((item) => <option key={item.path} value={item.path} />)}</datalist>
        </label>
        {action === 'rename' && (
          <label>Destination field
            <input className="mg-input" value={target} onChange={(e) => change(setTarget)(e.target.value)} placeholder="profile.fullName" />
          </label>
        )}
        {action === 'convert' && (
          <div><span>New type</span><GlideSelect options={['number', 'string', 'boolean']} value={type} onChange={change(setType)} ariaLabel="New type" /></div>
        )}
        <button type="submit" className="rk-cta rk-ws-btn" disabled={!collection.documents.length}><ScanEye size={15} />Preview migration</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {preview ? <Comparison key={runId} name={collection.name} preview={preview} onQuery={onQuery} /> : (
          <div className="mg-empty"><ScanEye size={26} /><h3>{collection.documents.length ? 'Compare before and after' : 'No documents to preview'}</h3>
          <p>Preview one change on a copy. Documents with missing fields, invalid conversions or occupied destinations stay unchanged.</p>
        </div>
      )}
    </div>
  );
}
