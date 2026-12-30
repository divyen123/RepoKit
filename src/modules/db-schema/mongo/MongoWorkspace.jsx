import { ArrowRight, Braces, Database, FileJson, GitCompareArrows, Layers3, Link2, ListTree, LockKeyhole, RotateCcw, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { describeCollection } from '../../../core/mongo/profile.js';
import { mongoExample } from '../../../data/mongoExample.js';
import ImportDialog from './ImportDialog.jsx';
import MigrationView from './MigrationView.jsx';
import QueryView from './QueryView.jsx';
import SchemaView from './SchemaView.jsx';
import './mongo.css';

const views = [['Schema', ListTree], ['Query', Braces], ['Migration', GitCompareArrows]];

function Collection({ collection, collections, onSelect }) {
  const { name, documents } = collection;
  const profile = useMemo(() => describeCollection(documents, collections), [documents, collections]);
  const references = profile.fields.filter((field) => field.ref);
  const [view, setView] = useState('Schema');
  const [preview, setPreview] = useState(null);
  const [usePreview, setUsePreview] = useState(false);
  const [query, setQuery] = useState(() => ({ id: 0, field: profile.fields.find((f) => f.repeated && f.path !== '_id') }));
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
            <button key={item.name} type="button" aria-pressed={name === item.name} onClick={() => onSelect(item)}>
              <Layers3 size={15} /><span>{item.name}</span><small>{item.documents.length}</small>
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
        <div className="mg-local"><LockKeyhole size={14} />Local sample<p>Documents stay in this tab. Reloading clears imported data.</p></div>
      </aside>
      <div className="mg-main">
        <div className="mg-title">
          <h2>{name}</h2>
          <span>{documents.length} {documents.length === 1 ? 'document' : 'documents'} · {profile.fields.length} {profile.fields.length === 1 ? 'field' : 'fields'}</span>
          <div className="mg-tabs" role="group" aria-label="MongoDB views">
            {views.map(([label, Icon]) => (
              <button type="button" key={label} aria-pressed={view === label} onClick={() => setView(label)}><Icon size={15} />{label}</button>
            ))}
          </div>
        </div>
        <div hidden={view !== 'Schema'} className="mg-view">
          <SchemaView profile={profile} documents={documents} onQuery={queryField} onMigrate={migrateField} />
        </div>
        <div hidden={view !== 'Query'} className="mg-view">
          <QueryView key={query.id} field={query.field} documents={documents} preview={preview} usePreview={usePreview} setUsePreview={setUsePreview} />
        </div>
        <div hidden={view !== 'Migration'} className="mg-view">
          <MigrationView key={migration.id} collection={collection} fields={profile.fields} initialField={migration.field}
            preview={preview} setPreview={(next) => { setPreview(next); setUsePreview(false); }}
            onQuery={() => { setUsePreview(true); setView('Query'); }} />
        </div>
      </div>
    </div>
  );
}

export default function MongoWorkspace({ switcher }) {
  const [collections, setCollections] = useState(mongoExample);
  const [collection, setCollection] = useState(collections[0]);
  const [version, setVersion] = useState(0);
  const [importing, setImporting] = useState(false);
  const example = collections === mongoExample;

  function load(items) {
    setVersion(version + 1);
    setCollections(items);
    setCollection(items[0]);
    setImporting(false);
  }

  return (
    <div className="rk-mongo">
      <div className="mg-bar">
        {switcher}
        <span><FileJson size={15} />{example ? 'Example shop' : 'Imported JSON'}</span>
        <div className="mg-line ml-auto">
          {!example && <button type="button" className="rk-dna-button" onClick={() => load(mongoExample)}><RotateCcw size={14} />Use example</button>}
          <button type="button" className="rk-cta rk-ws-btn" onClick={() => setImporting(true)}><Upload size={14} />Import JSON</button>
        </div>
      </div>
      <Collection key={version + ':' + collection.name} collection={collection} collections={collections} onSelect={setCollection} />
      {importing && <ImportDialog onImport={load} onClose={() => setImporting(false)} />}
    </div>
  );
}
