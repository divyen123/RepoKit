import { Database, PlugZap, RefreshCw, Unplug } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../../core/apiClient.js';
import Collection from './Collection.jsx';

export default function LiveWorkspace({ switcher, connection, canRead, onManage, onDisconnect, comparison }) {
  const { path } = connection;
  const [list, setList] = useState(connection.result);
  const [collection, setCollection] = useState({ name: '', documents: [] });
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const latest = useRef(0);
  const collections = useMemo(() => list.collections.map((name) => ({ name })), [list]);
  const live = useMemo(() => ({ path, canRead }), [path, canRead]);
  // A refresh waiting for the collection list must not start a sample after disconnect.
  useEffect(() => () => { latest.current++; }, []);

  async function select(name, refresh = false) {
    const id = ++latest.current;
    setPending(name || 'collections');
    setError('');
    try {
      if (refresh) {
        const next = await apiRequest(path + '/collections', { method: 'POST' });
        if (id !== latest.current) return;
        setList(next);
        if (!next.collections.includes(name)) {
          setCollection({ name: '', documents: [] });
          return;
        }
      }
      const result = await apiRequest(path + '/sample', { method: 'POST', body: { collection: name } });
      if (id !== latest.current) return;
      setCollection({ name, documents: result.rows, truncated: result.truncated, unsupported: result.unsupported });
      setRevision(id);
    } catch (err) {
      if (id === latest.current) setError(err.message);
    } finally {
      if (id === latest.current) setPending('');
    }
  }

  const empty = !collection.name && (
    <div className="mg-empty">
      <Database size={24} />
      <h3>{collections.length ? 'Choose a collection' : 'No visible collections'}</h3>
      <p>{!canRead ? 'Your role can list collections. Developers and admins can read documents.' : collections.length
        ? 'Select a collection to inspect up to 100 documents or 500 KB. Live queries run against the full collection.'
        : 'Check the database name and read permissions, then refresh.'}</p>
    </div>
  );

  return (
    <div className="rk-mongo">
      <div className="mg-bar">
        {switcher}
        <strong className="mg-source"><PlugZap size={15} />Live · {connection.name}</strong>
        <div className="mg-line ml-auto">
          <button type="button" className="rk-dna-button" disabled={!!pending} onClick={() => select(collection.name, true)}><RefreshCw size={14} />Refresh</button>
          <button type="button" className="rk-dna-button" onClick={onManage}>Connections</button>
          <button type="button" className="rk-dna-button" onClick={onDisconnect}><Unplug size={14} />Disconnect</button>
        </div>
      </div>
      {list.truncated && <p role="status" className="mg-banner">Showing the first 200 collections.</p>}
      {pending && <p role="status" className="mg-banner">Loading {pending}…</p>}
      {error && <p role="alert" className="mg-banner">{error}{collection.name && ` Still showing ${collection.name}.`}</p>}
      {collection.truncated && <p className="mg-banner">
        {collection.unsupported ? 'Sampling stopped at a document outside the supported field, type or nesting limits.'
          : 'Schema and migration previews use up to 100 documents or 500 KB.'} Live queries use the full collection.
      </p>}
      <Collection key={revision} collection={collection} collections={collections} onSelect={(item) => { if (item.name !== collection.name || pending) void select(item.name); }}
        live={live} notice={empty} comparison={comparison} />
    </div>
  );
}
