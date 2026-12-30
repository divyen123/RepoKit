import { useMemo, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { downloadTextFile } from '../core/download.js';
import { scopeFromImpact } from '../core/handoff/scope.js';
import { SCENARIOS } from '../core/impact/engine.js';
import { buildVerification, checklistText, contextSelection, impactPaths, impactReport } from '../core/impact/report.js';
import ImpactGraph from './ImpactGraph.jsx';
import { AdvancedDisclosure } from './WorkspaceUI.jsx';
import SpringCheck from './SpringCheck.jsx';
import GlideSelect from './GlideSelect.jsx';

const PRIORITY = ['Critical', 'High', 'Medium', 'Low'];

function ContextReview({ impact, analysis, close, send }) {
  const paths = useMemo(() => contextSelection(impact, analysis), [impact, analysis]);
  const [chosen, setChosen] = useState(() => new Set(paths.slice(0, 100)));
  const [query, setQuery] = useState('');
  const matches = paths.filter((p) => p.toLowerCase().includes(query.toLowerCase()));

  function toggle(path) {
    setChosen((old) => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path);
      else if (next.size < 100) next.add(path);
      return next;
    });
  }

  return (
    <section className="rk-ws-panel space-y-2.5" aria-label="Review fix context">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold">Generate Fix Context ({chosen.size} files)</h2>
        <button type="button" className="rk-ws-ghost-btn" onClick={close}>Cancel</button>
      </div>
      <input className="rk-ws-input" placeholder="Filter suggested files…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="rk-impact-file-list">
        {matches.slice(0, 80).map((path) => (
          <div key={path} className="py-0.5">
            <SpringCheck
              checked={chosen.has(path)}
              disabled={chosen.size >= 100 && !chosen.has(path)}
              onChange={() => toggle(path)}
              boxSize={15}
              boxRadius={4}
              fontSize={12}
              rowHeight={22}
              color="var(--text-secondary)"
              className="rk-impact-check rk-sc-truncate w-full"
              label={<span className="block truncate font-mono-code text-xs">{path}</span>}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="rk-dna-button" onClick={close}>Cancel</button>
        <button type="button" className="rk-cta rk-ws-btn" disabled={!chosen.size} onClick={() => send([...chosen])}>
          Open in Smart Context
        </button>
      </div>
    </section>
  );
}

export default function ImpactResults({ impact, source, options, stale, rerun }) {
  const { state, dispatch } = useWorkspace();
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState('all');
  const [depth, setDepth] = useState(6);
  const [sort, setSort] = useState('distance');
  const [selected, setSelected] = useState(impact.targets[0] || '');
  const [review, setReview] = useState(false);

  const checklist = useMemo(() => buildVerification(impact, source.analysis, source.files), [impact, source]);
  const checklistLines = useMemo(() => checklistText(checklist), [checklist]);
  const filtered = useMemo(() => impact.findings
    .filter((f) => f.distance <= depth && (priority === 'all' || f.priority === priority) && f.path.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => sort === 'path' ? a.path.localeCompare(b.path)
      : sort === 'priority' ? PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || a.distance - b.distance
        : a.distance - b.distance || a.path.localeCompare(b.path)), [impact, depth, priority, query, sort]);
  const relatedTests = useMemo(() => impact.findings.filter((f) => f.relationship === 'Related test' || /test/i.test(f.relationship)), [impact]);
  const inspected = impact.findings.find((f) => f.path === selected);
  const screens = useMemo(() => impact.findings.filter((f) => f.screen), [impact]);
  const used = impact.findings.some((f) => f.relationship === 'dependent');

  function addToPacker() {
    dispatch({ type: 'SET_CHECKED_PATHS', paths: [...new Set([...state.checkedPaths, ...impactPaths(impact)])] });
    dispatch({ type: 'SET_ACTIVE_TAB', tab: 'packer' });
  }
  function send(paths) {
    dispatch({
      type: 'SET_SMART_DRAFT',
      draft: {
        paths,
        task: `Review the proposed ${(SCENARIOS.find((s) => s.id === impact.scenario)?.label || 'change').toLowerCase()} for ${impact.targets.join(', ')}${impact.symbol ? ' · ' + impact.symbol : ''}.`,
        checklist: checklistText(checklist).join('\n'),
      },
    });
    setReview(false);
  }
  function download(format) {
    const content = format === 'json' ? JSON.stringify({ version: 1, impact, checklist }, null, 2) : impactReport(impact, checklist);
    downloadTextFile(`change-impact.${format === 'json' ? 'json' : 'md'}`, content,
      format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8');
  }
  function toggleCritical(path) {
    const critical = options.critical.includes(path) ? options.critical.filter((p) => p !== path) : [...options.critical, path];
    rerun({ ...options, critical });
  }

  return (
    <div className="space-y-3">
      <div className="rk-ws-panel flex flex-wrap items-center justify-between gap-2.5">
        <div className="rk-dna-compact-stats">
          {impact.kind ? (
            <>
              <span><strong>{impact.metrics.screens}</strong> {impact.metrics.screens === 1 ? 'screen' : 'screens'}</span>
              <span><strong>{impact.metrics.files}</strong> other {impact.metrics.files === 1 ? 'file' : 'files'}</span>
            </>
          ) : (
            <>
              <span><strong>{impact.metrics.direct}</strong> direct</span>
              <span><strong>{impact.metrics.indirect}</strong> indirect</span>
            </>
          )}
          <span><strong>{impact.metrics.tests}</strong> related tests</span>
          <span><strong>{impact.coverage}%</strong> parsed</span>
          {impact.unresolved.length > 0 && <span className="text-[var(--warn-text)]"><strong>{impact.unresolved.length}</strong> unresolved</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="rk-cta rk-ws-btn" disabled={stale} onClick={() => setReview(true)}>
            Generate Fix Context
          </button>
          <button type="button" className="rk-dna-button" disabled={stale} onClick={addToPacker}>Add to Packer</button>
          <button type="button" className="rk-dna-button" disabled={stale} onClick={() => dispatch({ type: 'SET_SCOPE', patch: { sent: scopeFromImpact(impact, checklist) }, show: true })}>
            Plan Handoff
          </button>
        </div>
      </div>

      <p className="text-xs text-[var(--text-muted)]">
        {impact.kind && <><strong className="font-mono-code">{impact.targets[0]}</strong> · </>}
        {impact.kind && !used ? 'Defined, but nothing RepoKit can read uses it. ' : ''}
        Static dependency paths indicate <strong>potential impact</strong>, not confirmed runtime breakage.
        {impact.truncated ? ' Analysis reached the traversal limit — increase it under Advanced Options.' : ''}
      </p>

      {review && !stale && (
        <ContextReview impact={impact} analysis={source.analysis} close={() => setReview(false)} send={send} />
      )}

      {screens.length > 0 && (
        <section className="rk-ws-panel" aria-label="Affected screens">
          <h2 className="text-xs font-semibold">Screens ({screens.length})</h2>
          <ul className="mt-1.5 divide-y divide-[var(--border-subtle)]">
            {screens.slice(0, 60).map((f) => (
              <li key={f.path} className="py-1.5">
                <button type="button" className="rk-path-link" onClick={() => setSelected(f.path)}>{f.path}</button>
                <p className="text-[11px] text-[var(--text-muted)] [overflow-wrap:anywhere]">{f.evidence}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ImpactGraph findings={filtered} selected={selected} onSelect={setSelected} />

      <section className="rk-ws-panel space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold">Affected Files ({filtered.length})</h2>
          <input
            className="rk-ws-input max-w-[220px]"
            placeholder="Filter affected files…"
            aria-label="Filter affected files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="rk-impact-table-wrap">
          <table className="rk-impact-table">
            <thead>
              <tr><th>File</th><th>Relationship</th><th>Dist</th><th>Priority</th><th>Confidence</th></tr>
            </thead>
            <tbody>
              {filtered.slice(0, 60).map((f) => (
                <tr key={f.path}>
                  <td><button type="button" className="rk-path-link" onClick={() => setSelected(f.path)}>{f.path}</button>
                    {impact.kind && f.evidence && <p className="text-[11px] text-[var(--text-muted)] [overflow-wrap:anywhere]">{f.evidence}</p>}
                  </td>
                  <td>{f.relationship}</td>
                  <td>{f.distance}</td>
                  <td>{f.priority}</td>
                  <td>{f.confidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {inspected && (
          <div className="rk-impact-inspector">
            <h3 className="font-mono-code text-xs font-semibold">{inspected.path}</h3>
            <p className="mt-1">{inspected.reason} {inspected.evidence}</p>
            <p className="mt-1 font-mono-code text-[11px]">{inspected.impactPath.join(' → ')}</p>
            <div className="rk-dna-actions mt-2" hidden={inspected.virtual}>
              <button type="button" className="rk-dna-button" disabled={stale} onClick={() => dispatch({ type: 'SET_DNA_FOCUS', path: inspected.path })}>Open in DNA</button>
              <button type="button" className="rk-dna-button" disabled={stale} onClick={() => toggleCritical(inspected.path)}>
                {options.critical.includes(inspected.path) ? 'Unmark critical' : 'Mark critical'}
              </button>
            </div>
          </div>
        )}
      </section>

      {relatedTests.length > 0 && (
        <section className="rk-ws-panel">
          <h2 className="text-xs font-semibold">Related Tests ({relatedTests.length})</h2>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {relatedTests.slice(0, 20).map((t) => (
              <button type="button" key={t.path} className="rk-stack-chip font-mono-code" onClick={() => setSelected(t.path)}>
                {t.path}
              </button>
            ))}
          </div>
        </section>
      )}

      <AdvancedDisclosure title="Filters, Checklist & Exports" hint="Priority, depth, verification checklist & report downloads">
        <div className="space-y-3">
          <div className="rk-impact-fields">
            <div className="rk-handoff-adv-field">
              <span>Priority filter</span>
              <GlideSelect
                options={['all', ...PRIORITY].map((p) => ({ value: p, label: p === 'all' ? 'All priorities' : p }))}
                value={priority}
                onChange={setPriority}
                ariaLabel="Priority filter"
                size="sm"
                radius={8}
                menuWidth={180}
                className="w-full"
              />
            </div>
            <div className="rk-handoff-adv-field">
              <span>Max distance</span>
              <GlideSelect
                options={[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))}
                value={String(depth)}
                onChange={(v) => setDepth(Number(v))}
                ariaLabel="Max distance"
                size="sm"
                radius={8}
                menuWidth={150}
                className="w-full"
              />
            </div>
            <div className="rk-handoff-adv-field">
              <span>Sort</span>
              <GlideSelect
                options={[
                  { value: 'distance', label: 'Distance' },
                  { value: 'path', label: 'Path' },
                  { value: 'priority', label: 'Priority' },
                ]}
                value={sort}
                onChange={setSort}
                ariaLabel="Sort affected files"
                size="sm"
                radius={8}
                menuWidth={160}
                className="w-full"
              />
            </div>
          </div>
          <div className="rk-dna-actions">
            <button type="button" className="rk-dna-button" disabled={stale} onClick={() => download('md')}>Export Markdown</button>
            <button type="button" className="rk-dna-button" disabled={stale} onClick={() => download('json')}>Export JSON</button>
            <button
              type="button"
              className="rk-dna-button"
              disabled={stale}
              onClick={() => dispatch({ type: 'SEND_HANDOFF_SOURCE', source: { name: 'Change Impact report', text: impactReport(impact, checklist), kind: 'report' } })}
            >
              Send to handoff
            </button>
          </div>
          <div>
            <h3 className="text-xs font-semibold">Verification checklist ({checklistLines.length})</h3>
            <ul className="rk-impact-checklist mt-1 space-y-1">
              {checklistLines.slice(0, 60).map((line, i) => (
                <li key={i}>
                  <SpringCheck
                    defaultChecked={false}
                    label={line}
                    strike="left"
                    doneOpacity={0.55}
                    align="top"
                    boxSize={15}
                    boxRadius={4}
                    fontSize={12.5}
                    rowHeight={22}
                    color="var(--text-secondary)"
                    className="rk-impact-check w-full"
                  />
                </li>
              ))}
            </ul>
          </div>
          {impact.unresolved.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs font-semibold">Unresolved imports ({impact.unresolved.length})</summary>
              {impact.unresolved.map((u, i) => <p key={i} className="mt-1 font-mono-code text-[11px]">{u.path} → {u.source}</p>)}
            </details>
          )}
        </div>
      </AdvancedDisclosure>
    </div>
  );
}
