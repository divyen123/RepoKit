import { ArrowRight, Braces, Database, GitCompareArrows, Layers3, Link2, ListTree, LockKeyhole } from 'lucide-react';
import { useMemo, useState } from 'react';
import { describeCollection } from '../../../core/mongo/profile.js';
import { mongoSnapshot } from '../../../core/schemaComparison.js';
import SchemaComparison from '../SchemaComparison.jsx';
import QueryPlan from '../QueryPlan.jsx';
import MigrationView from './MigrationView.jsx';
import QueryView from './QueryView.jsx';
import SchemaView from './SchemaView.jsx';

const views = [['Schema', ListTree], ['Query', Braces], ['Migration', GitCompareArrows]];

export default function Collection({ collection, collections, onSelect, live, notice, comparison }) {
  const { name, documents } = collection;
  // Only the selected collection is sampled. Don't infer missing references from unloaded data.
  const profile = useMemo(() => describeCollection(documents, live ? [] : collections), [documents, collections, live]);
  const references = profile.fields.filter((field) => field.ref);
  const [view, setView] = useState('Schema');
  const [preview, setPreview] = useState(null);
  const [usePreview, setUsePreview] = useState(false);
  const [query, setQuery] = useState(() => ({ id: 0, field: live ? null : profile.fields.find((f) => f.repeated && f.path !== '_id') }));
  const [migration, setMigration] = useState({ id: 0 });

  function queryField(field) {
    setUsePreview(false);
    setQuery({ id: query.id + 1, field });
    setView('Query');
  }
  function migrateField(field) {
    setPreview(null);
    setUsePreview(false);
    setMigration({ id: migration.id + 1, field });
    setView('Migration');
  }

  return (
    <div className="mg-layout">
      <aside>
        <h3><Database size={14} />Collections <span>{collections.length}</span></h3>
        <div className="mg-collections" role="group" aria-label="MongoDB collections">
          {collections.map((item) => (
            <button key={item.name} type="button" aria-pressed={name === item.name} disabled={live && !live.canRead} onClick={() => onSelect(item)}>
              <Layers3 size={15} /><span>{item.name}</span>{!live && <small>{item.documents.length}</small>}
            </button>
          ))}
        </div>
        {references.length > 0 && (
          <div className="mg-refs">
            <h3><Link2 size={15} />Possible links</h3>
            {references.map((field) => (
              <button key={field.path} type="button" onClick={() => onSelect(collections.find((item) => item.name === field.ref.name))}>
                <span>{field.path}</span><span><ArrowRight size={13} /> {field.ref.name}._id</span>
                {!!field.ref.missing && <small>{field.ref.missing} unmatched</small>}
              </button>
            ))}
          </div>
        )}
        <div className="mg-local"><LockKeyhole size={14} />{live ? 'Read-only connection' : 'Local sample'}
          <p>{live ? 'Only live queries run on MongoDB. Migrations preview the sample in this tab.' : 'Documents stay in this tab. Reloading clears imported data.'}</p>
        </div>
      </aside>
      {notice || <div className="mg-main">
        <div className="mg-title">
          <h2>{name}</h2>
          <QueryPlan engine="MongoDB" />
          <SchemaComparison {...comparison} capture={() => mongoSnapshot(profile, documents.length, (comparison.source || 'Local') + ' · ' + name)} />
          <span>{documents.length} {live ? 'sampled ' : ''}{documents.length === 1 ? 'document' : 'documents'} · {profile.fields.length} {profile.fields.length === 1 ? 'field' : 'fields'}</span>
          <div className="mg-tabs" role="group" aria-label="MongoDB views">
            {views.map(([label, Icon]) => (
              <button type="button" key={label} aria-pressed={view === label} onClick={() => setView(label)}><Icon size={15} />{label}</button>
            ))}
          </div>
        </div>
        <div hidden={view !== 'Schema'} className="mg-view">
          {collection.truncated && !documents.length
            ? <p className="mg-empty">No document fit the sample. Use Query to filter the collection or project fewer fields.</p>
            : <SchemaView profile={profile} documents={documents} onQuery={queryField} onMigrate={migrateField} />}
        </div>
        <div hidden={view !== 'Query'} className="mg-view">
          <QueryView key={query.id} field={query.field} documents={documents} preview={preview} usePreview={usePreview} setUsePreview={setUsePreview}
            liveUrl={live?.path} collectionName={name} />
        </div>
        <div hidden={view !== 'Migration'} className="mg-view">
          {live && <p className="mg-banner">Preview changes on the sample only. Nothing will be written to MongoDB.</p>}
          <MigrationView key={migration.id} collection={collection} fields={profile.fields} initialField={migration.field}
            preview={preview} setPreview={(next) => { setPreview(next); setUsePreview(false); }}
            onQuery={() => { setUsePreview(true); setView('Query'); }} />
        </div>
      </div>}
    </div>
  );
}
