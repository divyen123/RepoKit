import { useState } from 'react';
import { apiRequest } from '../../core/apiClient.js';

const empty = (url) => ({ url, result: null, pinned: null, status: '', ticket: null });

/** Scope both snapshots to a connection. Ignore late responses, even after switching away and back. */
export default function useSqlQuery(project, connection) {
  const url = project && connection ? `/api/projects/${project}/db/connections/${connection}/query` : '';
  const [query, setQuery] = useState(() => empty(url));
  if (query.url !== url) setQuery(empty(url));

  async function run(sql) {
    if (!url) {
      setQuery({ ...empty(url), status: 'Connect to apps/server + PostgreSQL in the header pill and select a saved DB connection to execute read-only queries.' });
      return;
    }
    if (query.ticket) return;
    const ticket = {};
    setQuery({ ...query, result: null, status: '', ticket });
    const finish = (result, status) => setQuery((prev) => prev.ticket === ticket ? { ...prev, result, status, ticket: null } : prev);
    try {
      const res = await apiRequest(url, { method: 'POST', body: { sql } });
      finish(res, `Returned ${res.rowCount} row(s) in ${res.durationMs} ms${res.truncated ? ' (capped)' : ''}.`);
    } catch (err) {
      finish(null, `Error: ${err.message}`);
    }
  }

  return { ...query, run, setPinned: (pinned) => setQuery((prev) => ({ ...prev, pinned })) };
}
