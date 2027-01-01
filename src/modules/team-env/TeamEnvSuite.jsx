import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FollowNotice from '../../components/FollowNotice.jsx';
import ImpactLink from '../../components/ImpactLink.jsx';
import PinButton, { RelatedMark } from '../../components/PinButton.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { envTarget } from '../../core/pin.js';
import { downloadTextFile } from '../../core/download.js';
import { isBinaryExtension, shouldIgnorePath } from '../../core/ignoreRules.js';
import {
  buildEnvExample,
  buildEnvMatrix,
  DEMO_ENV_FILES,
  envFilesFromRepo,
  findEnvPaths,
  groupEnvFiles,
} from '../../core/envMatrix.js';
import VaultPanel from './VaultPanel.jsx';
import EnvValidation from './EnvValidation.jsx';
import EnvResolution from './EnvResolution.jsx';

const FILTERS = [
  { id: 'all', label: 'All keys' },
  { id: 'missing', label: 'Missing' },
  { id: 'diff', label: 'Different' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'risk', label: 'Flagged' },
];

function Definitions({ cell, name }) {
  const { definitions, duplicateInFile } = cell;
  if (!definitions.length) return null;
  const label = duplicateInFile ? 'Duplicate' : 'Override';
  return (
    <details className="mt-1 max-w-56 text-[11px] text-[var(--text-secondary)]">
      <summary className="cursor-pointer whitespace-nowrap font-medium text-[var(--warn-text)]" aria-label={`${label} definitions for ${name}`}>
        {label} · {definitions.length}
      </summary>
      <ol className="mt-1 max-h-36 min-w-36 space-y-1 overflow-y-auto [overflow-wrap:anywhere]">
        {definitions.map(({ path, line }, index) => (
          <li key={index}>
            <code>{path}:{line}</code>
            {index === definitions.length - 1 && <strong className="block text-[var(--text-primary)]">Used in preview</strong>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export default function TeamEnvSuite({ active = true, repoFiles = null, focus = null, onKeysChange, onRegisterActions = null, onShowImpact }) {
  const { pin, relation } = useFollow();
  const [seenFocus, setSeenFocus] = useState(null);
  const [envFiles, setEnvFiles] = useState(DEMO_ENV_FILES);
  const [source, setSource] = useState(0);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [revealed, setRevealed] = useState({});
  const [newKey, setNewKey] = useState('');
  const [newEnv, setNewEnv] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef(null);

  // This page stays open behind other suites, so shown values are hidden again on leaving.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (!active) setRevealed({});
  }, [active]);

  const repoEnvPaths = useMemo(() => findEnvPaths(repoFiles), [repoFiles]);

  const replaceFiles = useCallback((next) => {
    setSource((value) => value + 1);
    setEnvFiles(next);
    setRevealed({});
    setNotice('');
    setFilter('all');
    setSearch('');
  }, []);

  function handleImportFromRepo() {
    if (repoEnvPaths.length) replaceFiles(envFilesFromRepo(repoFiles));
  }

  // Opened for one key: show the project's own files if only the demo is loaded.
  const isDemo = envFiles === DEMO_ENV_FILES;
  if (focus !== seenFocus) {
    setSeenFocus(focus);
    if (focus) {
      if (isDemo) handleImportFromRepo();
      setFilter('all');
      setSearch(focus.key || '');
    }
  }

  const matrix = useMemo(() => buildEnvMatrix(envFiles), [envFiles]);
  // Names only, so search can find them from other pages.
  useEffect(() => { onKeysChange?.(isDemo ? [] : matrix.rows.map((row) => row.key)); }, [isDemo, matrix.rows, onKeysChange]);
  const followedRef = useRef(null);
  useEffect(() => { if (active && pin) followedRef.current?.scrollIntoView({ block: 'nearest' }); }, [active, pin]);
  const query = search.trim().toLowerCase();

  const visibleRows = useMemo(
    () => matrix.rows.filter((row) => {
      if (query && !row.key.toLowerCase().includes(query)) return false;
      if (filter === 'missing') return row.hasMissing;
      if (filter === 'diff') return row.hasDifferentValues;
      if (filter === 'duplicates') return row.hasDuplicates;
      if (filter === 'risk') return row.riskCount > 0;
      return true;
    }),
    [matrix.rows, query, filter],
  );

  async function handleUploadFiles(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    event.target.value = '';
    const next = [];
    for (const file of files) {
      const path = file.webkitRelativePath || file.name;
      if (file.size > 250 * 1024 || shouldIgnorePath(path) || isBinaryExtension(path)) continue;
      try {
        next.push({ path, content: await file.text() });
      } catch {
        // Keep the readable files and report the skipped count below.
      }
    }
    const skipped = files.length - next.length;
    if (next.length) replaceFiles(groupEnvFiles(next));
    if (skipped) setNotice(`Skipped ${skipped} ${skipped === 1 ? 'file' : 'files'}. Use readable text files of up to 250 KB outside ignored folders.`);
  }

  function handleAddEnv(event) {
    event.preventDefault();
    const cleaned = newEnv.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleaned || Object.hasOwn(envFiles, cleaned)) return;
    setEnvFiles((prev) => ({ ...prev, [cleaned]: '' }));
    setNewEnv('');
  }

  function handleAddKey(event) {
    event.preventDefault();
    const cleaned = newKey.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '');
    if (!cleaned) return;
    if (matrix.rows.some((row) => row.key === cleaned)) {
      setNotice(`${cleaned} already exists. Its current definition was kept.`);
      setSearch(cleaned);
      setFilter('all');
      return;
    }
    setNotice('');
    setEnvFiles((prev) => {
      const firstEnv = Object.keys(prev)[0];
      if (!firstEnv) return prev;
      const current = prev[firstEnv];
      const next = Array.isArray(current) ? [...current, { path: 'Added key', content: cleaned + '=' }] : `${current}\n${cleaned}=`;
      return { ...prev, [firstEnv]: next };
    });
    setSearch('');
    setFilter('all');
    setNewKey('');
  }

  function toggleReveal(cellId) {
    setRevealed((prev) => ({ ...prev, [cellId]: !prev[cellId] }));
  }

  useEffect(() => {
    if (!onRegisterActions) return undefined;
    onRegisterActions({
      openUpload: () => fileRef.current?.click(),
      loadDemo: () => replaceFiles(DEMO_ENV_FILES),
      exportExample: () => {
        downloadTextFile('.env.example', `${buildEnvExample(matrix.rows)}\n`, 'text/plain;charset=utf-8');
      },
    });
    return () => {
      onRegisterActions(null);
    };
  }, [onRegisterActions, matrix.rows, replaceFiles]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-base)]">
      <input ref={fileRef} type="file" aria-label="Environment files" multiple accept=".env,.env.*,text/plain" className="hidden" onChange={handleUploadFiles} />

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5 lg:overflow-hidden">
        <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Total keys</p>
            <p className="rk-nums mt-1 text-xl font-semibold text-[var(--text-primary)]">{matrix.summary.totalKeys}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Missing in an env</p>
            <p className="rk-nums mt-1 text-xl font-semibold text-[var(--warn-text)]">{matrix.summary.missingRows}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Different values</p>
            <p className="rk-nums mt-1 text-xl font-semibold text-[var(--info-text)]">{matrix.summary.differentRows}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Secret findings</p>
            <p className="rk-nums mt-1 text-xl font-semibold text-[var(--err-text)]">{matrix.summary.riskRows}</p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter environment keys">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  filter === item.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {item.label}{item.id === 'duplicates' && ` (${matrix.summary.duplicateRows})`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EnvValidation key={source} matrix={matrix} />
            <EnvResolution key={'resolution-' + source} groups={envFiles} compare={!!repoFiles && !isDemo} />
            {repoEnvPaths.length > 0 && (
              <button type="button" onClick={handleImportFromRepo} className="rk-dna-button inline-flex h-8 items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Import from Hub ({repoEnvPaths.length})
              </button>
            )}
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search key…"
                aria-label="Search environment key"
                className="h-8 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <form onSubmit={handleAddKey} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="NEW_KEY"
                aria-label="Add environment key"
                className="h-8 w-32 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button type="submit" className="rk-dna-button inline-flex h-8 items-center gap-1">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Key
              </button>
            </form>
            <form onSubmit={handleAddEnv} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newEnv}
                onChange={(e) => setNewEnv(e.target.value)}
                placeholder="preview"
                aria-label="Add environment column"
                className="h-8 w-28 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button type="submit" className="rk-dna-button inline-flex h-8 items-center gap-1">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Env
              </button>
            </form>
          </div>
        </div>

        {notice && <p role="status" className="text-xs text-[var(--warn-text)]">{notice}</p>}
        {filter === 'duplicates' && matrix.summary.duplicateRows > 0 && (
          <p className="text-xs text-[var(--text-secondary)]">Duplicates repeat a key in one file. Overrides span files in the same environment. Expand a label to see file names and line numbers. The last definition wins in this preview.</p>
        )}
        {pin?.kind === 'env' && !matrix.rows.some((row) => row.key === pin.key) && (
          <FollowNotice name={pin.key} where="these .env files" onImport={repoEnvPaths.length && isDemo ? handleImportFromRepo : undefined} />
        )}

        <div className="grid shrink-0 grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="max-h-[60vh] min-h-[260px] min-w-0 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:max-h-none lg:min-h-0">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <th className="px-3 py-2.5 font-semibold text-[var(--text-primary)]">Variable</th>
                  {matrix.environments.map((env) => (
                    <th key={env} className="px-3 py-2.5 font-semibold capitalize text-[var(--text-primary)]">{env}</th>
                  ))}
                  <th className="px-3 py-2.5 font-semibold text-[var(--text-primary)]">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleRows.map((row) => {
                  const target = envTarget(row.key), related = relation(target);
                  return (
                  <tr key={row.key} ref={related === 'pinned' ? followedRef : undefined} className={`hover:bg-[var(--bg-hover)] ${related ? `rk-follow is-${related}` : ''}`}>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex items-center gap-1.5 font-mono-code font-medium text-[var(--text-primary)]">
                        {row.sensitive && <Lock className="h-3 w-3 shrink-0 text-[var(--accent-text)]" aria-label="Sensitive key" />}
                        <span className="truncate">{row.key}</span>
                        <RelatedMark target={target} />
                        <PinButton target={target} />
                        <ImpactLink name={row.key} onClick={() => onShowImpact(target)} />
                      </div>
                    </td>
                    {matrix.environments.map((env) => {
                      const cell = row.cells[env];
                      const cellId = `${env}:${row.key}`;
                      const isShown = Boolean(revealed[cellId]);
                      return (
                        <td key={env} className="px-3 py-2.5 align-middle">
                          {!cell.present ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--warn-text)]/35 bg-[var(--warn-soft,transparent)] px-2 py-0.5 text-[11px] font-medium text-[var(--warn-text)]">
                              Missing
                            </span>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="max-w-[130px] truncate font-mono-code text-[11px] text-[var(--text-secondary)]">
                                {row.sensitive && !isShown ? cell.masked : cell.value}
                              </span>
                              {row.sensitive && (
                                <button
                                  type="button"
                                  onClick={() => toggleReveal(cellId)}
                                  aria-label={isShown ? `Hide ${row.key} in ${env}` : `Reveal ${row.key} in ${env}`}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                                >
                                  {isShown ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                                </button>
                              )}
                            </div>
                          )}
                          <Definitions cell={cell} name={`${row.key} in ${env}`} />
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                      {row.riskCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--err-text)]">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          {row.riskCount} {row.riskCount === 1 ? 'finding' : 'findings'}
                        </span>
                      ) : row.hasDuplicates ? (
                        <span className="text-[11px] font-medium text-[var(--warn-text)]">Repeated key</span>
                      ) : row.hasMissing ? (
                        <span className="text-[11px] font-medium text-[var(--warn-text)]">Incomplete</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ok-text)]">
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Synced
                        </span>
                      )}
                    </td>
                  </tr>
                  );
                })}
                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={matrix.environments.length + 2} className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                      No environment keys match the active filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="min-h-0 min-w-0">
            {active && <VaultPanel onShowImpact={onShowImpact} />}
          </div>
        </div>
      </div>
    </div>
  );
}
