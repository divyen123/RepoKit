import { Database, Plus, RefreshCw, Save } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { useSaas } from '../../context/useSaas.js';
import { apiRequest } from '../../core/apiClient.js';

/** The saved connections of one project. Give it the project as its key, so that each project starts with a new panel. */
export default function LiveDbPanel({
  onIntrospected,
  onConnectionChange,
  activeConnectionId,
  diagramPositions,
  inline = false,
}) {
  const { isConnected, activeProject, serverStatus, serverText } = useSaas();
  const [connections, setConnections] = useState([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const isOpen = useRef(true); // false once another project is open, so a late answer cannot end up in that one

  const projectId = activeProject?.id;

  useEffect(() => {
    isOpen.current = true;
    return () => { isOpen.current = false; };
  }, []);

  const loadConnections = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest(`/api/projects/${projectId}/db/connections`);
      if (!isOpen.current) return;
      const list = Array.isArray(res?.connections) ? res.connections : [];
      setConnections(list);
      if (list.length > 0 && !activeConnectionId) {
        onConnectionChange?.(list[0].id);
      }
    } catch (error) {
      setErr(error.message);
    }
  }, [projectId, activeConnectionId, onConnectionChange]);

  useEffect(() => {
    if (!isConnected || !projectId) return;
    const timer = setTimeout(() => { void loadConnections(); }, 0);
    return () => clearTimeout(timer);
  }, [isConnected, projectId, loadConnections]);

  if (!isConnected) {
    return (
      <div
        className={
          inline
            ? 'flex min-h-8 min-w-0 grow basis-[300px] items-center text-[11px] text-[var(--text-muted)]'
            : 'border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2 text-[11px] text-[var(--text-muted)]'
        }
      >
        <span className="min-w-0">
          {serverStatus === 'online'
            ? 'Live PostgreSQL mode: sign in and select a project in the header to connect a database.'
            : `Local DDL mode active. ${serverText.hint} sign in from the header pill to connect a live database.`}
        </span>
      </div>
    );
  }

  async function handleAddConnection(e) {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/db/connections`, {
        method: 'POST',
        body: { name: name.trim(), connectionUrl: url.trim(), sslRequired: false },
      });
      if (!isOpen.current) return;
      setConnections((prev) => [...prev, res.connection]);
      onConnectionChange?.(res.connection.id);
      setName('');
      setUrl('');
      setMsg(`Saved encrypted connection "${res.connection.name}".`);
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleIntrospect() {
    if (!activeConnectionId) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/db/connections/${activeConnectionId}/introspect`, {
        method: 'POST',
      });
      if (!isOpen.current) return;
      onIntrospected?.(res.schema, res.notes || [], connections.find((item) => item.id === activeConnectionId)?.name || 'Live diagram');
      setMsg(`Introspected ${res.schema.tables.length} table(s) and ${res.schema.relations.length} foreign key(s).`);
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDiagram() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await apiRequest(`/api/projects/${projectId}/db/diagrams`, {
        method: 'POST',
        body: {
          connectionId: activeConnectionId || undefined,
          name: `Diagram ${new Date().toLocaleDateString()}`,
          positions: diagramPositions || {},
          snapshot: {},
        },
      });
      setMsg('Saved diagram layout to PostgreSQL.');
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={
        inline
          ? 'flex min-w-0 grow basis-[360px] flex-col gap-1.5 text-xs'
          : 'flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2.5 text-xs'
      }
    >
      <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1.5">
        <Database className="h-3.5 w-3.5 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
        <span className="shrink-0 whitespace-nowrap text-[11px] font-medium text-[var(--ok-text)]">
          Live DB ({activeProject.name}):
        </span>
        {connections.length > 0 && (
          <>
            <GlideSelect
              options={connections.map((c) => ({ value: c.id, label: `${c.name} (${c.databaseHint || 'db'})` }))}
              value={activeConnectionId}
              onChange={(val) => onConnectionChange?.(val)}
              ariaLabel="Saved PostgreSQL connection"
              size="sm"
              radius={8}
              menuWidth={210}
              className="rk-compact-glide shrink-0"
              surfaceColor="var(--bg-elevated)"
              highlightColor="var(--bg-hover)"
            />
            <button type="button" onClick={() => void handleIntrospect()} disabled={busy} className="rk-dna-button inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap text-[11px]">
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" /> Introspect
            </button>
            <button type="button" onClick={() => void handleSaveDiagram()} disabled={busy} className="rk-dna-button inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap text-[11px]">
              <Save className="h-3 w-3" aria-hidden="true" /> Save Layout
            </button>
          </>
        )}
        <form onSubmit={handleAddConnection} autoComplete="off" className="flex min-w-0 max-w-[372px] grow basis-[280px] items-center gap-1.5">
          <input
            type="text"
            name="db_connection_name"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Conn name"
            aria-label="Connection name"
            className="h-7 w-24 min-w-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <input
            type="password"
            name="pg_connection_url"
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="postgresql://ro_user:pass@host:5432/db"
            aria-label="PostgreSQL connection URL"
            className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 font-mono-code text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={busy || !name.trim() || !url.trim()} className="rk-dna-button inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap text-[11px] disabled:opacity-45">
            <Plus className="h-3 w-3" aria-hidden="true" /> Add DB
          </button>
        </form>
      </div>
      {(msg || err) && (
        <div className="flex flex-wrap items-center gap-2">
          {msg && <span role="status" className="text-[11px] text-[var(--ok-text)]">{msg}</span>}
          {err && <span role="alert" className="text-[11px] text-[var(--err-text)]">{err}</span>}
        </div>
      )}
    </div>
  );
}
