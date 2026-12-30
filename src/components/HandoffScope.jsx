import { ChevronRight, ScanSearch } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { useScopeResult } from '../hooks/useScopeResult.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import {
  buildScopePlan,
  describeChange,
  readScopeFile,
  saveStartingPoint,
  SCOPE_FILE,
  SCOPE_LEVELS,
  SCOPE_LIMIT,
  scopeReport,
  scopeSummary,
  writeScopeFile,
} from '../core/handoff/scope.js';

const SHOWN = 60;
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const when = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const shorten = (paths) => paths.slice(0, 5).join(', ') + (paths.length > 5 ? ` and ${paths.length - 5} more` : '');

function ProtectedField({ value, imported, onChange }) {
  return (
    <label className="rk-handoff-adv-field">
      <span>Protected files{imported && <small className="ml-1.5 font-normal text-[var(--text-muted)]">· imported</small>}</span>
      <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} placeholder={'.env\nsrc/db'} className="font-mono-code" />
    </label>
  );
}

function Instructions({ steps }) {
  return steps?.length ? (
    <details className="text-xs [overflow-wrap:anywhere]">
      <summary className="cursor-pointer">Change and verification</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4">{steps.map((line, i) => <li key={i}>{line}</li>)}</ul>
    </details>
  ) : null;
}

function PlanForm({ preview, plan, sent, typed, protectedField, busy, onTyped, onRemoveSent, onPick, onSave }) {
  return (
    <>
      <p className="rk-handoff-hint">
        List what the agent should change. RepoKit adds the files that depend on them, and compares the whole project once the agent is done.
      </p>
      {sent && (
        <div className="rk-handoff-row flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-xs [overflow-wrap:anywhere]">
            From Change Impact: <strong className="font-mono-code">{sent.label}</strong>
          </p>
          <button type="button" className="rk-dna-button" onClick={onRemoveSent}>Remove</button>
          <Instructions steps={sent.steps} />
        </div>
      )}
      <div className="rk-handoff-adv-grid">
        <label className="rk-handoff-adv-field">
          <span>Files to change</span>
          <textarea rows={3} value={typed} onChange={(e) => onTyped(e.target.value)} placeholder={'src/api/orders.js\nsrc/components/orders'} className="font-mono-code" />
        </label>
        {protectedField}
      </div>
      <p className="rk-handoff-hint">One file, folder or pattern like <code className="font-mono-code">*.sql</code> per line.</p>
      {preview && plan.planned.length > 0 && (
        <div className="space-y-1 text-xs" role="status">
          <p>
            <strong>{count(preview.files, 'file')}</strong> to change · <strong>{plan.predicted.length.toLocaleString()}</strong> more predicted · <strong>{preview.guardedFiles.toLocaleString()}</strong> protected
          </p>
          {preview.fresh.length > 0 && <p className="text-[var(--text-muted)] [overflow-wrap:anywhere]">Not in the project yet, so treated as new: {shorten(preview.fresh)}</p>}
          {preview.conflicts.length > 0 && <p className="text-[var(--warn-text)] [overflow-wrap:anywhere]">Both in the plan and protected, so a change will be flagged: {shorten(preview.conflicts)}</p>}
        </div>
      )}
      {preview?.unmatched.length > 0 && (
        <p className="text-xs text-[var(--warn-text)] [overflow-wrap:anywhere]">Protected, but not among the files RepoKit reads: {shorten(preview.unmatched)}</p>
      )}
      <div className="rk-dna-actions">
        <button type="button" className="rk-cta rk-handoff-btn-sm" disabled={busy || !plan?.planned.length} onClick={onSave}>
          {busy ? 'Reading project…' : 'Save Starting Point'}
        </button>
        <button type="button" className="rk-dna-button" onClick={onPick}>Pick in Change Impact</button>
      </div>
    </>
  );
}

function ChangeList({ level, items, onOpen }) {
  const list = (
    <ul className="divide-y divide-[var(--border-subtle)]">
      {items.slice(0, SHOWN).map((item) => (
        <li key={item.path} className="py-1.5">
          <button type="button" className="rk-path-link" onClick={() => onOpen(item.path)}>{item.path}</button>
          <p className="text-[11px] text-[var(--text-muted)] [overflow-wrap:anywhere]">{describeChange(item)}.{item.reason ? ` ${item.reason}` : ''}</p>
        </li>
      ))}
      {items.length > SHOWN && <li className="py-1.5 text-[11px] text-[var(--text-muted)]">{items.length - SHOWN} more in the report</li>}
    </ul>
  );
  const title = `${level.label} (${items.length})`;
  if (level.id === 'planned' || level.id === 'predicted') {
    return (
      <details className="rk-handoff-subdisclosure">
        <summary><ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" /><span>{title}</span></summary>
        <div className="rk-handoff-subbody"><p className="rk-handoff-hint">{level.hint}</p>{list}</div>
      </details>
    );
  }
  return (
    <section className="rk-handoff-row" aria-label={level.label}>
      <h3 className={`text-xs font-semibold ${level.id === 'protected' ? 'text-[var(--err-text)]' : level.id === 'outside' ? 'text-[var(--warn-text)]' : ''}`}>{title}</h3>
      <p className="rk-handoff-hint">{level.hint}</p>
      {list}
    </section>
  );
}

function ScopeResults({ result, onOpen }) {
  return (
    <div className="space-y-2">
      <p role="status" className="text-xs font-semibold">{scopeSummary(result)}</p>
      {SCOPE_LEVELS.map((level) => {
        const items = result.changes.filter((c) => c.level === level.id);
        return items.length > 0 && <ChangeList key={level.id} level={level} items={items} onOpen={onOpen} />;
      })}
      {result.changes.length > 0 && result.untouched.length > 0 && (
        <p className="text-xs [overflow-wrap:anywhere]">Planned but not changed: <span className="font-mono-code">{shorten(result.untouched)}</span></p>
      )}
      {result.unreadable > 0 && <p className="text-xs text-[var(--warn-text)]">{count(result.unreadable, 'file')} couldn’t be read. Open the project again to include {result.unreadable === 1 ? 'it' : 'them'}.</p>}
      {result.ignored > 0 && <p className="text-xs text-[var(--warn-text)]">{count(result.ignored, 'file')} skipped, because your ignore list has changed since the starting point.</p>}
      <p className="rk-handoff-hint">
        Predictions come from static analysis and can miss links. Files on your ignore list, such as <code className="font-mono-code">package-lock.json</code>, aren’t compared.
      </p>
    </div>
  );
}

/** Records the project before a handoff, then shows which files the agent changed and whether the plan covered them. */
export default function HandoffScope({ protectedText, protectedImported, onProtectedChange, analysis, analysisBusy, onNotice }) {
  const { state, dispatch, applyIgnorePatterns, loadFolderFiles } = useWorkspace();
  const { repoName, files, ignorePatterns: ignore } = state, { sent, typed } = state.scope;
  const { start, unread, isReadAgain, result } = useScopeResult(analysis, analysisBusy);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const panel = useRef(null), folderInput = useRef(null), fileInput = useRef(null);

  useEffect(() => {
    if (!sent) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setOpen(true);
    window.requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'start' }));
  }, [sent]);

  const typedNow = useDeferredValue(typed), protectedNow = useDeferredValue(protectedText);
  const plan = useMemo(() => (repoName && !start
    ? buildScopePlan({ analysis, paths: [...Object.keys(files), ...unread.map(([path]) => path)], typed: typedNow, protectedText: protectedNow, sent })
    : null), [repoName, start, analysis, files, unread, typedNow, protectedNow, sent]);
  const flagged = result ? result.counts.protected + result.counts.outside + result.counts.linked : 0;
  const settling = typedNow !== typed || protectedNow !== protectedText;

  const setScope = (patch) => { setError(''); dispatch({ type: 'SET_SCOPE', patch }); };
  const showOnGraph = (path = '') => dispatch({ type: 'SET_DNA_FOCUS', path, lens: 'footprint' });
  const download = (point) => downloadTextFile(SCOPE_FILE, writeScopeFile(point), 'application/json');

  function save() {
    const point = saveStartingPoint({ repository: repoName, files, unread, ignore, plan, readAt: state.loadedAt });
    setScope({ start: point, sent: null });
    download(point);
    onNotice(`Starting point saved, and the plan added to HANDOFF.md. Keep ${SCOPE_FILE} in case this page closes.`);
  }

  async function openSaved(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > SCOPE_LIMIT) { setError('This scope file is larger than 20 MB.'); return; }
    const loaded = readScopeFile(await file.text());
    if (loaded.error) setError(loaded.error);
    else setScope({ start: loaded.start });
  }

  function readAgain() {
    // A folder opened with write access can be read again without asking for it.
    if (state.isWritableFolder) applyIgnorePatterns(ignore);
    else folderInput.current?.click();
  }

  async function copyReport() {
    const res = await copyToClipboard(scopeReport(start, result));
    onNotice(res.ok ? 'Scope report copied to clipboard.' : res.error);
  }

  const protectedField = <ProtectedField value={protectedText} imported={protectedImported} onChange={onProtectedChange} />;
  const chip = result
    ? (flagged ? ['review', `${flagged} to review`] : ['auto', result.changes.length ? 'Within the plan' : 'No changes'])
    : isReadAgain ? ['empty', 'Comparing…'] : start ? ['edited', 'Starting point saved'] : ['empty', 'Not started'];

  return (
    <details ref={panel} className="rk-handoff-accordion" open={open} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
      <summary className="rk-handoff-summary">
        <ChevronRight className="rk-handoff-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <ScanSearch className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
        <span className="rk-handoff-summary-title">Scope Check</span>
        <span className={`rk-handoff-status is-${chip[0]}`}>{chip[1]}</span>
      </summary>
      <div className="rk-handoff-panel space-y-3">
        <input ref={folderInput} type="file" multiple webkitdirectory="" className="hidden" aria-label="Open the project again"
          onChange={(e) => { if (e.target.files?.length) loadFolderFiles(e.target.files); e.target.value = ''; }} />
        <input ref={fileInput} type="file" accept=".json" className="hidden" aria-label="Open a saved starting point" onChange={openSaved} />

        {start ? (
          <>
            <div className="space-y-1 text-xs [overflow-wrap:anywhere]">
              <p><strong>Starting point:</strong> {when(start.readAt)} · {count(start.files.size + start.unread.size, 'file')}</p>
              <p><strong>Plan:</strong> {start.plan.label ? `${start.plan.label} · ` : ''}{count(start.plan.planned.length, 'entry', 'entries')} to change, {start.plan.predicted.length.toLocaleString()} predicted, {start.plan.protected.length.toLocaleString()} protected</p>
              {result && <p><strong>Compared with:</strong> the project as read on {when(state.loadedAt)}</p>}
            </div>
            {repoName && start.repository !== repoName && (
              <p role="alert" className="rk-smart-warning">This starting point is for {start.repository || 'another project'}, but {repoName} is open.</p>
            )}
            <Instructions steps={start.plan.steps} />
            {sent && <p role="alert" className="rk-smart-warning">Your new plan from Change Impact is waiting. Choose New Plan to use it instead of this one.</p>}
            {isReadAgain && analysisBusy && <p role="status" className="text-xs text-[var(--text-muted)]">Reading the project…</p>}
            {result && <ScopeResults result={result} onOpen={showOnGraph} />}
            {!isReadAgain && (
              <p className="text-xs">When the agent is done, {repoName ? 'read the project again' : 'open the project'} to see everything that changed.</p>
            )}
            <div className="rk-dna-actions">
              <button type="button" className={result ? 'rk-dna-button' : 'rk-cta rk-handoff-btn-sm'} onClick={readAgain}>
                {repoName ? (state.isWritableFolder ? 'Check for Changes' : 'Open Project Again') : 'Open Project'}
              </button>
              {repoName && <button type="button" className="rk-dna-button" onClick={() => showOnGraph()}>Show on Graph</button>}
              {result?.changes.length > 0 && (
                <>
                  <button type="button" className="rk-dna-button" onClick={copyReport}>Copy Report</button>
                  <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('scope-check.md', scopeReport(start, result), 'text/markdown;charset=utf-8')}>Download Report</button>
                </>
              )}
              {!result && <button type="button" className="rk-dna-button" onClick={() => download(start)}>Download Again</button>}
              <button type="button" className="rk-dna-button" onClick={() => setScope({ start: null })}>New Plan</button>
            </div>
          </>
        ) : (
          <>
            {repoName ? (
              <PlanForm
                plan={plan}
                preview={plan?.preview}
                sent={sent}
                typed={typed}
                protectedField={protectedField}
                busy={analysisBusy || settling}
                onTyped={(value) => setScope({ typed: value })}
                onRemoveSent={() => setScope({ sent: null })}
                onPick={() => dispatch({ type: 'SET_ACTIVE_TAB', tab: 'impact' })}
                onSave={save}
              />
            ) : (
              <>
                <p className="rk-handoff-hint">Open your project to plan a handoff, or open a starting point you saved earlier.</p>
                <button type="button" className="rk-cta rk-handoff-btn-sm" onClick={readAgain}>Open Project</button>
                {protectedField}
              </>
            )}
            <p className="rk-handoff-hint">
              Is the agent already done?{' '}
              <button type="button" className="font-medium text-[var(--accent-text)] underline-offset-2 hover:underline" onClick={() => fileInput.current?.click()}>Open {SCOPE_FILE}</button>
            </p>
          </>
        )}
        {error && <p role="alert" className="rk-smart-warning">{error}</p>}
      </div>
    </details>
  );
}
