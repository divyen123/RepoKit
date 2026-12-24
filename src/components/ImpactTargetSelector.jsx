import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SCENARIOS } from '../core/impact/engine.js';
import { AdvancedDisclosure } from './WorkspaceUI.jsx';
import SpringCheck from './SpringCheck.jsx';
import GlideSelect from './GlideSelect.jsx';

export default function ImpactTargetSelector({ files, options, setOptions, onSelectSingle, onAnalyze, busy }) {
  const [query, setQuery] = useState('');
  const [multiMode, setMultiMode] = useState(false);
  const [page, setPage] = useState(0);
  const matches = useMemo(() => files.filter((f) => f.path.toLowerCase().includes(query.toLowerCase())), [files, query]);
  const target = options.targets.length === 1 ? files.find((f) => f.path === options.targets[0]) : null;
  const pages = Math.max(1, Math.ceil(matches.length / 80));
  const currentPage = Math.min(page, pages - 1);

  function toggleMulti(path) {
    setOptions((old) => ({
      ...old,
      symbol: '',
      targets: old.targets.includes(path)
        ? old.targets.filter((p) => p !== path)
        : old.targets.length < 100 ? [...old.targets, path] : old.targets,
    }));
  }

  function critical(path) {
    setOptions((old) => ({
      ...old,
      critical: old.critical.includes(path) ? old.critical.filter((p) => p !== path) : [...old.critical, path],
    }));
  }

  return (
    <div className="space-y-2.5">
      <div className="rk-ws-panel space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="rk-dna-search min-w-0 flex-1">
            <Search size={14} aria-hidden="true" />
            <input
              value={query}
              placeholder="Select a file to analyze its potential impact…"
              aria-label="Search repository files"
              onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            />
          </label>
          {multiMode && (
            <button
              type="button"
              className="rk-cta rk-ws-btn"
              disabled={!options.targets.length || busy}
              onClick={onAnalyze}
            >
              Analyze Impact ({options.targets.length})
            </button>
          )}
        </div>

        <div className="rk-impact-file-list">
          {matches.slice(currentPage * 80, (currentPage + 1) * 80).map((f) => {
            const active = options.targets.includes(f.path);
            return (
              <div key={f.path} className="rk-impact-file-row">
                {multiMode ? (
                  <SpringCheck
                    checked={active}
                    disabled={options.targets.length >= 100 && !active}
                    onChange={() => toggleMulti(f.path)}
                    boxSize={15}
                    boxRadius={4}
                    fontSize={12}
                    rowHeight={26}
                    color="var(--text-secondary)"
                    className="rk-impact-check rk-sc-truncate min-w-0 flex-1 py-0.5"
                    label={<span className="block truncate font-mono-code text-xs">{f.path}</span>}
                  />
                ) : (
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectSingle(f.path)}
                    className={`flex flex-1 items-center justify-between gap-2 rounded px-1.5 py-1 text-left font-mono-code text-xs ${
                      active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{f.path}</span>
                    <small className="shrink-0 text-[var(--text-muted)]">{f.incoming.length} in</small>
                  </button>
                )}
                {multiMode && (
                  <button
                    type="button"
                    className="rk-ws-ghost-btn"
                    aria-pressed={options.critical.includes(f.path)}
                    onClick={() => critical(f.path)}
                  >
                    {options.critical.includes(f.path) ? 'Critical' : 'Mark critical'}
                  </button>
                )}
              </div>
            );
          })}
          {!matches.length && <p className="rk-dna-hint py-2">No matching files.</p>}
        </div>

        {pages > 1 && (
          <div className="rk-dna-toolbar">
            <span className="rk-dna-hint">Page {currentPage + 1} of {pages}</span>
            <div className="rk-dna-actions">
              <button type="button" className="rk-dna-button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
              <button type="button" className="rk-dna-button" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      <AdvancedDisclosure
        title="Advanced Options"
        hint="Multi-file, symbols, scenarios, depth & limits"
        onReset={() => {
          setMultiMode(false);
          setOptions((old) => ({ ...old, symbol: '', scenario: 'internal', depth: 3, limit: 300, includeTests: true, critical: [] }));
        }}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <SpringCheck
              checked={multiMode}
              onChange={setMultiMode}
              label="Multi-file target selection"
              boxSize={16}
              boxRadius={5}
              fontSize={12}
              rowHeight={22}
              color="var(--text-secondary)"
              className="rk-handoff-check"
            />
            <SpringCheck
              checked={options.includeTests}
              onChange={(next) => setOptions({ ...options, includeTests: next })}
              label="Include related tests"
              boxSize={16}
              boxRadius={5}
              fontSize={12}
              rowHeight={22}
              color="var(--text-secondary)"
              className="rk-handoff-check"
            />
          </div>
          <div className="rk-impact-fields">
            <div className="rk-handoff-adv-field">
              <span>Change scenario</span>
              <GlideSelect
                options={SCENARIOS.map((s) => ({ value: s.id, label: s.label }))}
                value={options.scenario}
                onChange={(v) => setOptions({ ...options, scenario: v })}
                ariaLabel="Change scenario"
                size="sm"
                radius={8}
                menuWidth={210}
                className="w-full"
              />
            </div>
            <div className="rk-handoff-adv-field">
              <span>Dependency depth</span>
              <GlideSelect
                options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} level${n > 1 ? 's' : ''}` }))}
                value={String(options.depth)}
                onChange={(v) => setOptions({ ...options, depth: Number(v) })}
                ariaLabel="Dependency depth"
                size="sm"
                radius={8}
                menuWidth={160}
                className="w-full"
              />
            </div>
            <div className="rk-handoff-adv-field">
              <span>Traversal limit</span>
              <GlideSelect
                options={[100, 300, 600, 1000].map((n) => ({ value: String(n), label: String(n) }))}
                value={String(options.limit)}
                onChange={(v) => setOptions({ ...options, limit: Number(v) })}
                ariaLabel="Traversal limit"
                size="sm"
                radius={8}
                menuWidth={150}
                className="w-full"
              />
            </div>
            <div className="rk-handoff-adv-field">
              <span>Exported symbol</span>
              <GlideSelect
                options={[
                  { value: '', label: 'Entire file' },
                  ...(target?.exports || []).filter((name) => name !== '*').map((name) => ({ value: name, label: name })),
                ]}
                value={options.symbol}
                disabled={!target?.exports?.length}
                onChange={(v) => setOptions({ ...options, symbol: v })}
                ariaLabel="Exported symbol"
                size="sm"
                radius={8}
                menuWidth={200}
                className="w-full"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="rk-dna-hint">Apply changes to re-run with updated depth, scenario, or symbol scope.</span>
            <button type="button" className="rk-dna-button" disabled={!options.targets.length || busy} onClick={onAnalyze}>
              Re-run Analysis
            </button>
          </div>
        </div>
      </AdvancedDisclosure>
    </div>
  );
}
