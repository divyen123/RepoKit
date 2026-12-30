import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { CopyDocument, DocumentView, Pager } from './Documents.jsx';

function FieldRows({ fields, count, depth = 0, onInspect, flat, selected }) {
  const [closed, setClosed] = useState(new Set());
  function toggle(path) {
    const next = new Set(closed);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setClosed(next);
  }
  return fields.map((field) => {
    const { path, key, types, children, present, issues, repeated } = field;
    const expandable = !flat && children.length > 0;
    const expanded = expandable && !closed.has(path);
    const label = flat ? path : key;
    return (
      <li key={path}>
        <div className="mg-field" data-selected={selected === path} style={{ '--level': depth }}>
          {expandable && (
            <button type="button" className="mg-toggle" aria-expanded={expanded} onClick={() => toggle(path)} aria-label={'Toggle ' + path}>
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          )}
          <button type="button" onClick={() => onInspect(field)} title={'Inspect ' + path} aria-label={'Inspect ' + path} className="mg-field-name">
            <span>{label}</span>
            {issues.length > 0 && <small>{issues.join(' · ')}</small>}
          </button>
          <span className="mg-types">{types.map((type) => <span key={type} data-type={type}>{type}</span>)}</span>
          <span className="mg-coverage" title={`${present} of ${count} documents, ${repeated} repeated values`}>
            <span><i style={{ width: (present / count * 100) + '%' }} /></span>{present}/{count}
          </span>
        </div>
        {expanded && <ul><FieldRows fields={children} count={count} depth={depth + 1} onInspect={onInspect} selected={selected} /></ul>}
      </li>
    );
  });
}

export default function SchemaView({ profile, documents, onQuery, onMigrate }) {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('');
  const [review, setReview] = useState(false);
  const term = filter.trim().toLowerCase();
  const flat = Boolean(term || review);
  const issues = profile.fields.filter((field) => field.issues.length);
  const fields = flat ? (review ? issues : profile.fields).filter((field) => field.path.toLowerCase().includes(term)) : profile.roots;
  const inspect = (field) => {
    setSelected(field);
    setIndex(field.issueIndex ?? field.seen.values().next().value);
  };
  return (
    <div className="mg-split mg-schema">
      <section className="mg-fields">
        <div className="mg-line mg-tools">
          <label className="mg-search"><Search size={14} /><input type="search" aria-label="Find a field" placeholder="Find a field…" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
          <button type="button" className="rk-dna-button" aria-pressed={review} onClick={() => setReview(!review)}>Needs review <span>{issues.length}</span></button>
        </div>
        <div className="mg-field mg-head"><span>Field</span><span>Type</span><span>Present</span></div>
        <ul><FieldRows fields={fields} count={documents.length} onInspect={inspect} flat={flat} selected={selected?.path} /></ul>
        {!fields.length && <p className="mg-empty">{review ? 'No matching fields need review.' : 'No matching fields.'}</p>}
      </section>
      <section className="mg-inspector">
        <div className="mg-line mg-tools">
          <h3>Document</h3>
          <Pager index={index} total={documents.length} onChange={setIndex} />
          {documents.length > 0 && <CopyDocument value={documents[index]} />}
        </div>
        {documents.length ? <DocumentView key={index + ':' + selected?.path} value={documents[index]} highlight={selected?.path} /> : <p className="mg-empty">This collection is empty.</p>}
        {selected && (
          <div className="mg-inspect">
            <strong>{selected.path}</strong>
            <p>{selected.seen.has(index) ? 'Present' : 'Missing'} in this document · {selected.repeated} repeated {selected.repeated === 1 ? 'value' : 'values'} in this collection</p>
            <div className="mg-line">
              <button type="button" className="rk-dna-button" onClick={() => onQuery(selected)}>Query field</button>
              {!selected.inArray && !selected.path.startsWith('_id.') && selected.path !== '_id' && <button type="button" className="rk-dna-button" onClick={() => onMigrate(selected.path)}>Migrate field</button>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
