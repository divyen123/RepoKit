import { Database, LockKeyhole, Plug, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import GlideSelect from '../../../components/GlideSelect.jsx';
import { apiRequest } from '../../../core/apiClient.js';
import { useSaas } from '../../../context/useSaas.js';

export default function ConnectionDialog({ base, project, selected, onOpen, onClose, onDelete }) {
  const dialog = useRef(null);
  const { serverStatus } = useSaas();
  const [saved, setSaved] = useState([]);
  const [id, setId] = useState(selected || '');
  const [name, setName] = useState('');
  const [database, setDatabase] = useState('');
  const [url, setUrl] = useState('');
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(base ? 'Loading connections…' : '');
  const [error, setError] = useState('');
  const admin = ['owner', 'admin'].includes(project?.role);
  const current = saved.find((item) => item.id === id) || saved[0];

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    const timer = base && setTimeout(async () => {
      try {
        const result = await apiRequest(base);
        if (node.open) setSaved(result.connections);
      } catch (err) {
        if (node.open) setError(err.message);
      } finally {
        if (node.open) setBusy('');
      }
    }, 0);
    return () => { clearTimeout(timer); node.close(); };
  }, [base]);

  async function submit(operation) {
    if (busy) return;
    setError('');
    setBusy(operation === 'delete' ? 'Removing…' : 'Connecting…');
    try {
      if (operation === 'delete') {
        await apiRequest(base + '/' + current.id, { method: 'DELETE' });
        if (!dialog.current?.open) return;
        onDelete(current.id);
        setSaved(saved.filter((item) => item.id !== current.id));
        setRemoving(false);
      } else {
        const save = operation === 'save';
        const path = save ? base : base + '/' + current.id + '/collections';
        const body = save ? { name, connectionUrl: url.trim(), database } : undefined;
        const result = await apiRequest(path, { method: 'POST', body, timeoutMs: 20000 });
        if (dialog.current?.open) onOpen(save ? result.connection : current, result);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="mg-connect-title" className="mg-dialog mg-connect" onCancel={onClose}>
      <div className="rk-mongo mg-connection-form">
        <div className="mg-line">
          <Database size={17} /><h2 id="mg-connect-title">Live MongoDB connection</h2>
          <button type="button" className="rk-ws-icon-btn ml-auto" onClick={onClose} aria-label="Close live connection settings"><X size={16} /></button>
        </div>
        {!project ? (
          <p>{serverStatus === 'online' ? 'Sign in and select a project in the server menu in the header.' : 'Connect to the RepoKit server, then sign in and select a project in the header.'} Your local MongoDB sample stays available.</p>
        ) : (
          <>
            <p>Project <strong>{project.name}</strong> · {project.role}. Open a connection to list collections. Documents are read when you select a collection.</p>
            {current && <>
              <div className="mg-line">
                <GlideSelect className="w-full max-w-[min(270px,55vw)]" ariaLabel="Saved MongoDB connection" options={saved.map((item) => ({ value: item.id, label: item.name }))}
                  value={current.id} menuWidth={240} disabled={!!busy} onChange={(value) => { setId(value); setRemoving(false); }} />
                {admin && <button type="button" className="rk-ws-icon-btn" disabled={!!busy} onClick={() => setRemoving(!removing)}
                  aria-label="Remove saved connection" title="Remove saved connection"><Trash2 size={14} /></button>}
                <button type="button" className="rk-ws-btn rk-cta ml-auto" disabled={!!busy || removing} onClick={() => submit('open')}><Plug size={14} />Connect</button>
              </div>
              {removing && <div className="mg-line">
                <p>Remove {current.name} from this project? The database will be untouched.</p>
                <button type="button" className="rk-dna-button" onClick={() => setRemoving(false)}>Cancel</button>
                <button type="button" className="rk-dna-button" disabled={!!busy} onClick={() => submit('delete')}>Remove connection</button>
              </div>}
            </>}
            {admin ? (
              <form onSubmit={(event) => { event.preventDefault(); void submit('save'); }} autoComplete="off">
                <h3>Add a connection</h3>
                <label>Connection name
                  <input className="mg-input" required maxLength={100} value={name} placeholder="Shop analytics" onChange={(event) => setName(event.target.value)} />
                </label>
                <label>MongoDB URI
                  <input className="mg-input" type="password" required maxLength={4096} value={url} autoComplete="new-password" data-lpignore="true" data-1p-ignore="true"
                    placeholder="mongodb+srv://user:password@cluster.example.com/shop" onChange={(event) => setUrl(event.target.value)} />
                </label>
                <label>Database name
                  <input className="mg-input" maxLength={63} value={database} placeholder="Optional if included in the URI" onChange={(event) => setDatabase(event.target.value)} />
                </label>
                <p><LockKeyhole size={13} /> Use a read-only MongoDB user. The RepoKit server checks the connection and encrypts the URI for this project.</p>
                <button type="submit" className="rk-ws-btn rk-cta self-end" disabled={!!busy || !name.trim() || !url.trim()}>Test and save</button>
              </form>
            ) : !current && !busy && <p>Ask a project admin to add a MongoDB connection.</p>}
            {busy && <p role="status">{busy}</p>}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
