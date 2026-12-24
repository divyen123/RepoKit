import { ChevronDown, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import { buildFixPackage, diffAudits, remediationPrompt, reportJson, reportMarkdown, simulateScore } from '../core/readiness/audit.js';
import { CATEGORIES } from '../core/readiness/rules.js';
import { useReadinessAudit } from '../hooks/useReadinessAudit.js';
import { ModuleHeader } from './WorkspaceUI.jsx';
import CometDial from './CometDial.jsx';
import SpringCheck from './SpringCheck.jsx';
import GlideSelect from './GlideSelect.jsx';

function scoreAccent(score) {
  if (score === null) return 'var(--text-muted)';
  if (score >= 75) return 'var(--budget-green)';
  if (score >= 60) return 'var(--budget-yellow)';
  if (score >= 40) return 'var(--budget-orange)';
  return 'var(--budget-red)';
}

const severity = (status) => ({
  fail: 'High',
  warning: 'Medium',
  pass: 'Informational',
  'not applicable': 'Informational',
  'not assessed': 'Informational',
})[status] || 'Informational';
const categoryName = (id) => CATEGORIES.find((c) => c.id === id)?.title || id;

function AgentSuggestion({ rule, close }) {
  const { state, dispatch } = useWorkspace();
  const [text, setText] = useState('## ' + rule.title + '\n- ' + rule.remediation);
  function confirm() {
    const existing = state.agents.customNotes.trim();
    dispatch({ type: 'UPDATE_AGENTS', patch: { customNotes: [existing, text.trim()].filter(Boolean).join('\n\n') } });
    dispatch({ type: 'SET_ACTIVE_TAB', tab: 'agents' });
    close();
  }
  return (
    <div className="rk-ws-panel space-y-2" role="region" aria-label="Review instruction suggestion">
      <h3 className="text-xs font-semibold">Append suggested instructions to AGENTS.md Studio</h3>
      <textarea className="rk-ws-input font-mono-code" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" className="rk-cta rk-ws-btn" disabled={!text.trim()} onClick={confirm}>Append &amp; open editor</button>
        <button type="button" className="rk-dna-button" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

function AuditResults({ audit, previousAudit, stale, isActive }) {
  const { state, dispatch, effectiveAgentsMd } = useWorkspace();
  const [showDetails, setShowDetails] = useState(false);
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [level, setLevel] = useState('all');
  const [query, setQuery] = useState('');
  const [simulated, setSimulated] = useState([]);
  const [showAll, setShowAll] = useState(false);
  const [suggestion, setSuggestion] = useState(null);
  const [packedId, setPackedId] = useState('');
  const [wasActive, setWasActive] = useState(isActive);
  const [visit, setVisit] = useState(0);

  if (isActive !== wasActive) {
    setWasActive(isActive);
    if (isActive) setVisit((v) => v + 1);
  }

  const delta = useMemo(() => diffAudits(previousAudit, audit), [previousAudit, audit]);

  async function handlePackageFix(item) {
    const rule = audit.rules.find((r) => r.id === item.id);
    if (!rule) return;
    const text = buildFixPackage({ rule, audit, files: state.files, agentsMdText: effectiveAgentsMd });
    const res = await copyToClipboard(text);
    if (res.ok) {
      setPackedId(item.id);
      setTimeout(() => setPackedId((cur) => (cur === item.id ? '' : cur)), 1800);
    }
  }

  const hypothetical = useMemo(() => simulateScore(audit.rules, simulated), [audit.rules, simulated]);
  const isTrying = simulated.length > 0 && audit.score !== null;
  const shown = isTrying ? hypothetical : audit;
  const improvements = showAll ? audit.improvements : audit.improvements.slice(0, 5);
  const hasPoints = audit.score !== null;
  function toggleFix(id) {
    setSimulated((old) => (old.includes(id) ? old.filter((value) => value !== id) : [...old, id]));
  }
  const filtered = audit.rules.filter((r) => (category === 'all' || r.category === category)
    && (status === 'all' || r.status === status)
    && (level === 'all' || severity(r.status) === level)
    && (r.title + ' ' + r.id + ' ' + r.evidence).toLowerCase().includes(query.toLowerCase()));

  function actionFor(item) {
    const rule = audit.rules.find((r) => r.id === item.id);
    if (!rule) return null;
    if (rule.category === 'instructions') {
      return <button type="button" className="rk-dna-button" disabled={stale} onClick={() => setSuggestion(rule)}>Open in AGENTS.md</button>;
    }
    if (rule.category === 'context') {
      return <button type="button" className="rk-dna-button" disabled={stale} onClick={() => dispatch({ type: 'SET_ACTIVE_TAB', tab: 'packer' })}>Open Context Packer</button>;
    }
    return (
      <button
        type="button"
        className="rk-dna-button"
        disabled={stale}
        onClick={() => dispatch({ type: 'SET_SMART_DRAFT', draft: { task: `Review ${rule.title.toLowerCase()}. ${rule.remediation}`, paths: rule.paths } })}
      >
        Fix in Smart Context
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <section className="rk-ws-panel rk-audit-overview">
        <CometDial
          key={`${audit.fingerprint}|${audit.score ?? 'none'}|${visit}`}
          readOnly
          animateOnMount={audit.score !== null}
          hideHead={audit.score === null}
          value={shown.score ?? 0}
          displayText={audit.score === null ? '—' : undefined}
          min={0}
          max={100}
          step={0.1}
          unit=""
          subtitle="/ 100"
          label={isTrying ? `Score with ${simulated.length} fixes tried: ${shown.score} out of 100` : `Readiness score ${audit.score === null ? 'unavailable' : `${audit.score} out of 100`}`}
          accent={scoreAccent(shown.score)}
          ink="var(--text-primary)"
          size={136}
          sweep={300}
          thickness={6}
          speed={10}
          tapBounce={0.24}
          cometReach={170}
          cometWidth={10}
        />
        <div className="rk-audit-overview-text space-y-1">
          <h2 className="text-sm font-semibold">
            {shown.classification}{audit.provisional ? ' · Provisional' : ''}
          </h2>
          {isTrying && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
              <span>
                With {simulated.length} {simulated.length === 1 ? 'fix' : 'fixes'}: <strong className="rk-nums">{audit.score} → {shown.score}</strong>. Your real score is still {audit.score}.
              </span>
              <button type="button" className="rk-ws-ghost-btn" onClick={() => setSimulated([])}>Clear</button>
            </p>
          )}
          <p className="text-xs text-[var(--text-secondary)]">
            {audit.coverage}% coverage · {audit.counts.pass} passed · {audit.counts.warning} warnings · {audit.counts.fail} failed
          </p>
          <p className="rk-dna-hint">
            Evidence-based heuristics only — security checks remain unassessed and scores do not guarantee AI performance.
          </p>
          <button type="button" className="rk-dna-button mt-1" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>
            {showDetails ? 'Hide Details' : 'View Details'}
          </button>
        </div>
      </section>

      {delta && (
        <section
          role="status"
          aria-label="Re-audit comparison"
          className="rk-ws-panel flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-[var(--text-primary)]">Re-audit Delta</strong>
            <span className="rk-nums font-mono-code text-[var(--text-secondary)]">
              {delta.previousScore ?? '—'} → {delta.currentScore ?? '—'}
              {delta.scoreDelta !== null && (
                <span className={delta.scoreDelta > 0 ? ' text-[var(--ok-text)]' : delta.scoreDelta < 0 ? ' text-[var(--err-text)]' : ''}>
                  {' '}({delta.scoreDelta > 0 ? '+' : ''}{delta.scoreDelta} pts)
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-[var(--ok-text)]">{delta.resolved.length} resolved</span>
            <span className="text-[var(--err-text)]">{delta.regressed.length} regressed</span>
            <span className="text-[var(--text-muted)]">In-memory only</span>
          </div>
        </section>
      )}

      {suggestion && !stale && <AgentSuggestion key={suggestion.id} rule={suggestion} close={() => setSuggestion(null)} />}

      <section className="rk-ws-panel space-y-2">
        <div>
          <h2 className="text-xs font-semibold">Top Improvements</h2>
          {hasPoints && improvements.length > 0 && <p className="rk-dna-hint">Tick a fix to see what it would do to the score. Nothing in your project changes.</p>}
        </div>
        {improvements.length === 0 ? (
          <p className="rk-dna-hint">No assessed improvements found.</p>
        ) : (
          <div className="space-y-1.5">
            {improvements.map((item) => (
              <div key={item.id} className="rk-readiness-row">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {hasPoints && (
                    <SpringCheck
                      checked={simulated.includes(item.id)}
                      onChange={() => toggleFix(item.id)}
                      ariaLabel={`Try this fix: ${item.title}`}
                      boxSize={16}
                      boxRadius={5}
                      rowHeight={18}
                      className="shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">{item.title}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">{item.remediation}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {hasPoints && <span className="rk-stack-chip rk-nums" title="What this fix alone would add to the score">+{item.impact} {item.impact === 1 ? 'point' : 'points'}</span>}
                  <span className="rk-stack-chip" title="Estimated effort">{item.effort} effort</span>
                  <button
                    type="button"
                    className="rk-dna-button"
                    disabled={stale}
                    onClick={() => handlePackageFix(item)}
                  >
                    {packedId === item.id ? 'Copied!' : 'Package Fix'}
                  </button>
                  {actionFor(item)}
                </div>
              </div>
            ))}
          </div>
        )}
        {audit.improvements.length > 5 && (
          <button type="button" className="rk-ws-ghost-btn" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show the top 5' : `Show all ${audit.improvements.length}`}
          </button>
        )}
      </section>

      {showDetails && (
        <div className="space-y-3">
          <section className="rk-ws-panel space-y-2">
            <h2 className="text-xs font-semibold">Category Breakdown</h2>
            <div className="rk-audit-categories">
              {audit.categories.map((c) => (
                <details key={c.id} className="rk-audit-category">
                  <summary>
                    <strong>{c.title}</strong>
                    <span>{c.percentage === null ? 'Not assessed' : `${c.percentage}%`}</span>
                  </summary>
                  <div className="rk-audit-track" aria-hidden="true"><i style={{ width: `${c.percentage || 0}%` }} /></div>
                  <p className="rk-dna-hint">{c.earned} earned · {c.assessed} assessed · {c.available} available</p>
                  {c.rules.map((r) => <p key={r.id} className="rk-audit-rule-line">{r.id} · {r.title} · {r.status}</p>)}
                </details>
              ))}
            </div>
          </section>

          <section className="rk-ws-panel space-y-2">
            <h2 className="text-xs font-semibold">All Findings ({filtered.length})</h2>
            <div className="rk-audit-filters">
              <label className="rk-handoff-adv-field"><span>Search</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rule or evidence…" /></label>
              <div className="rk-handoff-adv-field">
                <span>Category</span>
                <GlideSelect
                  options={[
                    { value: 'all', label: 'All categories' },
                    ...CATEGORIES.map((c) => ({ value: c.id, label: c.title })),
                  ]}
                  value={category}
                  onChange={setCategory}
                  ariaLabel="Filter by category"
                  size="sm"
                  radius={8}
                  menuWidth={210}
                  className="w-full"
                />
              </div>
              <div className="rk-handoff-adv-field">
                <span>Status</span>
                <GlideSelect
                  options={['all', 'pass', 'warning', 'fail', 'not applicable', 'not assessed'].map((s) => ({
                    value: s,
                    label: s === 'all' ? 'All statuses' : s,
                  }))}
                  value={status}
                  onChange={setStatus}
                  ariaLabel="Filter by status"
                  size="sm"
                  radius={8}
                  menuWidth={190}
                  className="w-full"
                />
              </div>
              <div className="rk-handoff-adv-field">
                <span>Severity</span>
                <GlideSelect
                  options={['all', 'High', 'Medium', 'Informational'].map((s) => ({
                    value: s,
                    label: s === 'all' ? 'All severities' : s,
                  }))}
                  value={level}
                  onChange={setLevel}
                  ariaLabel="Filter by severity"
                  size="sm"
                  radius={8}
                  menuWidth={180}
                  className="w-full"
                />
              </div>
            </div>
            {filtered.map((r) => (
              <details key={r.id} className="rk-audit-finding">
                <summary>
                  <span className="rk-smart-tag">{r.status}</span> <strong>{r.title}</strong>
                  <span>{r.id} · {severity(r.status)}</span>
                </summary>
                <p>{r.description}</p>
                <p><b>Category</b> · {categoryName(r.category)} · <b>Confidence</b> · {r.confidence}</p>
                <p><b>Evidence</b> · {r.evidence}</p>
                {r.paths.map((path) => (
                  <button type="button" className="rk-path-link" key={path} disabled={stale} onClick={() => dispatch({ type: 'SET_DNA_FOCUS', path })}>
                    {path} · View in DNA
                  </button>
                ))}
              </details>
            ))}
          </section>

          <section className="rk-ws-panel space-y-1">
            <h2 className="text-xs font-semibold">Methodology &amp; Limitations</h2>
            <p className="rk-dna-hint">{audit.methodology}</p>
            {audit.limitations.map((l) => <p key={l} className="rk-dna-hint">{l}</p>)}
          </section>
        </div>
      )}

      <article className="rk-audit-print"><pre>{reportMarkdown(audit)}</pre></article>
    </div>
  );
}

export default function ReadinessAuditor() {
  const { state, dispatch } = useWorkspace();
  const analysis = useSharedAnalysis();
  const audit = useReadinessAudit(analysis?.status === 'ready' ? analysis.result : null, state.files, state.repoName, state.ignorePatterns);
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [historyByRepo, setHistoryByRepo] = useState({});
  const menuRef = useRef(null);
  const lastAutoKeyRef = useRef('');

  // Track previous in-memory audit per repository name (never persisted to localStorage).
  const currentTs = audit.audit?.timestamp || '';
  const historyEntry = historyByRepo[state.repoName || ''];
  if (audit.audit && currentTs && historyEntry?.current?.timestamp !== currentTs) {
    setHistoryByRepo((prev) => {
      const prior = prev[state.repoName || '']?.current || null;
      return {
        ...prev,
        [state.repoName || '']: { previous: prior, current: audit.audit },
      };
    });
  }
  const previousAudit = historyEntry?.current?.timestamp === currentTs ? historyEntry.previous : (historyEntry?.current || null);

  // Auto-run readiness audit once shared repository analysis is ready.
  useEffect(() => {
    if (analysis?.status !== 'ready') return;
    if (state.activeTab !== 'audit') return;
    const key = `${state.repoName}|${analysis.result.fingerprint}`;
    if (lastAutoKeyRef.current === key && (audit.audit && !audit.stale || audit.job)) return;
    lastAutoKeyRef.current = key;
    audit.run();
    // Reset key on cleanup so React StrictMode remounts re-start the cancelled worker cleanly.
    return () => { lastAutoKeyRef.current = ''; };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis?.status, analysis?.result, state.activeTab, state.repoName]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e) => { if (!menuRef.current?.contains(e.target)) setExportOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setExportOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [exportOpen]);

  function exportReport(type) {
    setExportOpen(false);
    if (!audit.audit || audit.stale) return;
    if (type === 'print') { window.print(); return; }
    if (type === 'prompt') {
      copyToClipboard(remediationPrompt(audit.audit)).then((r) => setNotice(r.ok ? 'Remediation prompt copied.' : r.error));
      return;
    }
    if (type === 'handoff') {
      dispatch({ type: 'SEND_HANDOFF_SOURCE', source: { name: 'AI Readiness report', text: reportMarkdown(audit.audit), kind: 'report' } });
      return;
    }
    const content = type === 'json' ? reportJson(audit.audit) : reportMarkdown(audit.audit);
    downloadTextFile(`readiness-report.${type === 'json' ? 'json' : 'md'}`, content,
      type === 'json' ? 'application/json' : 'text/markdown;charset=utf-8');
  }

  return (
    <div className="rk-module-shell rk-audit">
      <ModuleHeader
        title="AI Readiness"
        description="Automated repository preparedness audit with prioritized improvements."
        actions={
          <>
            <button
              type="button"
              className="rk-dna-button inline-flex items-center gap-1"
              disabled={analysis?.status !== 'ready' || Boolean(audit.job && !audit.job.error)}
              onClick={() => {
                if (analysis?.status === 'ready') lastAutoKeyRef.current = `${state.repoName}|${analysis.result.fingerprint}`;
                audit.run();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Re-audit</span>
            </button>
            {audit.audit && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={exportOpen}
                  disabled={audit.stale}
                  onClick={() => setExportOpen((v) => !v)}
                  className="rk-dna-button inline-flex items-center gap-1"
                >
                  <span>Export</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {exportOpen && (
                  <div role="menu" className="rk-handoff-menu">
                    <button type="button" role="menuitem" onClick={() => exportReport('md')}>Download Markdown</button>
                    <button type="button" role="menuitem" onClick={() => exportReport('json')}>Download JSON</button>
                    <button type="button" role="menuitem" onClick={() => exportReport('prompt')}>Copy remediation prompt</button>
                    <button type="button" role="menuitem" onClick={() => exportReport('print')}>Print report</button>
                    <div className="rk-handoff-menu-sep" role="separator" />
                    <button type="button" role="menuitem" onClick={() => exportReport('handoff')}>Send to handoff</button>
                  </div>
                )}
              </div>
            )}
          </>
        }
      />

      <div className="rk-module-body rk-scroll">
        {analysis?.status === 'loading' && (
          <p role="status" className="text-xs text-[var(--text-muted)]">Preparing repository analysis…</p>
        )}
        {['error', 'cancelled'].includes(analysis?.status) && (
          <p role="status" className="text-xs text-[var(--warn-text)]">
            {analysis.message || 'Analysis paused.'}{' '}
            <button type="button" className="underline" onClick={analysis.retry}>Retry</button>
          </p>
        )}
        {audit.job && (
          <p role="status" className="text-xs text-[var(--text-muted)]">
            {audit.job.error || `${audit.job.stage}…`}
          </p>
        )}
        {notice && <p role="status" className="text-xs text-[var(--ok-text)]">{notice}</p>}
        {audit.stale && (
          <p role="alert" className="rk-smart-warning">Audit belongs to an earlier repository state. Click Re-audit to refresh.</p>
        )}
        {audit.audit ? (
          <AuditResults key={audit.audit.timestamp} audit={audit.audit} previousAudit={previousAudit} stale={audit.stale} isActive={state.activeTab === 'audit'} />
        ) : (
          analysis?.status === 'ready' && !audit.job && (
            <p className="rk-dna-hint">Running readiness checks locally…</p>
          )
        )}
      </div>
    </div>
  );
}
