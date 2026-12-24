import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import PinButton from './PinButton.jsx';

const COPY = {
  column: { search: 'Search columns, for example users.email', empty: 'No database columns found. RepoKit reads .sql files, Drizzle tables and Prisma models.' },
  env: { search: 'Search env keys, for example DATABASE_URL', empty: 'No env keys found in .env files or in code.' },
  prompt: { search: 'Search prompts in this project', empty: 'No prompts found. RepoKit looks for text in names such as SYSTEM_PROMPT, in system messages, and in prompts/ folders.' },
};
const PAGE_SIZE = 80;

/** Remounted for each kind, so the search and page start fresh. */
export default function ImpactDataSelector({ kind, scan, selectedId, onSelect, onRetry }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const targets = useMemo(() => (scan?.targets || []).filter((t) => t.kind === kind), [scan, kind]);
  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return targets.filter((t) => words.every((word) => `${t.label} ${t.detail}`.toLowerCase().includes(word)));
  }, [targets, query]);

  if (scan?.error) {
    return (
      <div className="rk-ws-panel flex flex-wrap items-center justify-between gap-2">
        <p role="alert" className="text-xs text-[var(--err-text)]">{scan.error}</p>
        <button type="button" className="rk-dna-button" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (!scan?.targets) {
    return (
      <div className="rk-ws-panel">
        <p role="status" className="text-xs text-[var(--text-secondary)]">
          Reading your files in the browser…{scan?.total ? ` ${scan.done} of ${scan.total}` : ''}
        </p>
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  return (
    <div className="rk-ws-panel space-y-2">
      <label className="rk-dna-search">
        <Search size={14} aria-hidden="true" />
        <input
          value={query}
          placeholder={COPY[kind].search}
          aria-label={COPY[kind].search}
          onChange={(e) => { setQuery(e.target.value); setPage(0); }}
        />
      </label>
      <div className="rk-impact-file-list">
        {matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((t) => {
          const active = t.id === selectedId;
          return (
            <div key={t.id} className="rk-impact-file-row">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(t)}
                className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1.5 py-1 text-left font-mono-code text-xs ${
                  active
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate">
                  {t.label}
                  {t.detail && <span className="font-normal text-[var(--text-muted)]"> · {t.detail}</span>}
                </span>
                <small className="shrink-0 text-[var(--text-muted)]">
                  {t.uses ? `used in ${t.uses} file${t.uses === 1 ? '' : 's'}` : 'no direct use'}
                </small>
              </button>
              <PinButton target={{ ...t, name: t.label }} />
            </div>
          );
        })}
        {!matches.length && <p className="rk-dna-hint py-2">{targets.length ? 'Nothing matches that search.' : COPY[kind].empty}</p>}
      </div>
      {pages > 1 && (
        <div className="rk-dna-toolbar">
          <span className="rk-dna-hint">Page {page + 1} of {pages}</span>
          <div className="rk-dna-actions">
            <button type="button" className="rk-dna-button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="rk-dna-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
