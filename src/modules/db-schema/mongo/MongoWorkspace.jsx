import { Database, FileJson, RotateCcw, Upload } from 'lucide-react';
import { useState } from 'react';
import { useSaas } from '../../../context/useSaas.js';
import { mongoExample } from '../../../data/mongoExample.js';
import Collection from './Collection.jsx';
import ImportDialog from './ImportDialog.jsx';
import ConnectionDialog from './ConnectionDialog.jsx';
import LiveWorkspace from './LiveWorkspace.jsx';
import './mongo.css';

export default function MongoWorkspace({ switcher, active }) {
  const { activeProject, user, isConnected } = useSaas();
  const scope = isConnected ? [user.id, activeProject.id, activeProject.role].join('/') : '';
  const [connection, setConnection] = useState(null);
  const [managing, setManaging] = useState(false);
  const [pinned, setPinned] = useState(null);
  if (pinned && pinned.scope !== scope) setPinned(null);
  const comparison = { pinned: pinned?.scope === scope ? pinned.snapshot : null, onPin: (snapshot) => setPinned(snapshot && { scope, snapshot }) };
  // A project, role or account change discards all remote data, including pending reads.
  if (connection && connection.scope !== scope) setConnection(null);
  const live = connection?.scope === scope ? connection : null;
  const base = scope && `/api/projects/${activeProject.id}/mongo/connections`;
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
    <>
      <div className="h-full" hidden={!!live}>
        <div className="rk-mongo">
          <div className="mg-bar">
            {switcher}
            <span><FileJson size={15} />{example ? 'Example shop' : 'Imported JSON'}</span>
            <div className="mg-line ml-auto">
              {!example && <button type="button" className="rk-dna-button" onClick={() => load(mongoExample)}><RotateCcw size={14} />Use example</button>}
              <button type="button" className="rk-dna-button" onClick={() => setManaging(true)}><Database size={14} />Live connection</button>
              <button type="button" className="rk-cta rk-ws-btn" onClick={() => setImporting(true)}><Upload size={14} />Import JSON</button>
            </div>
          </div>
          <Collection key={version + ':' + collection.name} collection={collection} collections={collections} onSelect={setCollection} comparison={comparison} />
          {active && importing && <ImportDialog onImport={load} onClose={() => setImporting(false)} />}
        </div>
      </div>
      {live && <LiveWorkspace key={live.id + ':' + live.version} connection={live} switcher={switcher} comparison={{ ...comparison, source: live.name }}
        canRead={['owner', 'admin', 'developer'].includes(activeProject.role)} onManage={() => setManaging(true)} onDisconnect={() => setConnection(null)} />}
      {active && managing && (
        <ConnectionDialog key={scope} project={isConnected ? activeProject : null} base={base} selected={live?.id}
          onClose={() => setManaging(false)} onDelete={(id) => { if (live?.id === id) setConnection(null); }}
          onOpen={(item, result) => {
            setConnection({ ...item, scope, result, path: base + '/' + item.id, version: (live?.version || 0) + 1 });
            setManaging(false);
          }} />
      )}
    </>
  );
}
