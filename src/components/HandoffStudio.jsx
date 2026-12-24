import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileJson,
  Files,
  FileUp,
  FolderGit2,
  Loader2,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { copyToClipboard, downloadBlob, downloadTextFile } from '../core/download.js';
import { generateHandoffDraft } from '../core/handoff/draftGenerator.js';
import { buildConsolidatedHandoffMd, handoffArtifacts } from '../core/handoff/export.js';
import { IMPORT_LIMIT } from '../core/handoff/importReport.js';
import {
  applyGeneratedDraft,
  createDraftState,
  DOCUMENT_SECTIONS,
  editSection,
  hasDraftUserChanges,
  mergeHandoff,
  refreshSection,
  resetSection,
  syncModelWithDraft,
  toggleSectionIncluded,
} from '../core/handoff/model.js';
import { createHandoffZip } from '../core/handoff/zip.js';
import { redactSecretsDetailed, scanTextForSecrets } from '../core/secretLinter.js';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useSmartSearch } from '../hooks/useSmartSearch.js';
import HandoffAdvanced from './HandoffAdvanced.jsx';
import { ImportDialog, ResetConfirmDialog, SectionExportDialog } from './HandoffDialogs.jsx';
import HandoffScope from './HandoffScope.jsx';
import HandoffSections from './HandoffSections.jsx';
import MarkdownPreview from './MarkdownPreview.jsx';
import RedactionPreviewDialog from './RedactionPreviewDialog.jsx';
import SplitWorkspace from './SplitWorkspace.jsx';
import SpringCheck from './SpringCheck.jsx';

const EMPTY_LIST = [];

function importedModelToDraft(incoming, prevDraft) {
  const edits = {};
  for (const id of DOCUMENT_SECTIONS) {
    if (id === 'next') continue;
    if (typeof incoming.draftSections?.[id] === 'string' && incoming.draftSections[id]) {
      edits[id] = { text: incoming.draftSections[id], baseContent: null, outdated: false, imported: true };
    }
  }
  const excluded = {};
  for (const id of incoming.excludedSections || []) excluded[id] = true;
  const nextDraft = {
    ...prevDraft,
    model: { ...incoming, instructionsApproved: false },
    edits,
    excluded,
    supportingEdit: incoming.supportingInstructions ? incoming.supportingInstructions : null,
    supportingBase: null,
    supportingOutdated: false,
    repoKey: incoming.repository || prevDraft.repoKey,
  };
  nextDraft.model = syncModelWithDraft(nextDraft);
  return nextDraft;
}

export default function HandoffStudio() {
  const { state, dispatch, activeTokenCounter, isExactMode } = useWorkspace();
  const shared = useSharedAnalysis();
  const dna = shared || { status: 'idle', done: 0, total: 0, result: null, name: '', files: null, patternKey: '', retry: () => {} };
  const [draft, setDraft] = useState(() => createDraftState(state.repoName || ''));
  const [pendingSwitchRepo, setPendingSwitchRepo] = useState(null);
  const [dismissedSwitchRepo, setDismissedSwitchRepo] = useState(null);
  const [debouncedTask, setDebouncedTask] = useState('');
  const [copied, setCopied] = useState(false);
  const [busyZip, setBusyZip] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState('Agent report');
  const [resetOpen, setResetOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [maskSecrets, setMaskSecrets] = useState(true);
  const [redactionOpen, setRedactionOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [createdAt] = useState(() => new Date().toISOString());

  const counter = useRef(0);
  const menuRef = useRef(null);
  const menuBtnRef = useRef(null);
  const activeRepoRef = useRef(state.repoName || '');
  const appliedAnalysisKeyRef = useRef('');

  const makeId = () => 'local-' + ++counter.current;

  // Keep current repository ref up to date to guard against stale worker results.
  useEffect(() => {
    activeRepoRef.current = state.repoName || '';
  }, [state.repoName]);

  // Close More Options popover on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e) {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Debounce next task for Smart Context relevant file suggestions.
  useEffect(() => {
    const raw = draft.model.next.objective.trim();
    const timer = window.setTimeout(() => setDebouncedTask(raw), 280);
    return () => window.clearTimeout(timer);
  }, [draft.model.next.objective]);

  const analysisReadyForCurrent = Boolean(
    state.repoName
    && dna.status === 'ready'
    && dna.name === state.repoName
    && dna.files === state.files
    && dna.result,
  );

  // Automatically generate/refresh draft when repo loads or analysis updates.
  useEffect(() => {
    if (!state.repoName) {
      if (draft.repoKey && hasDraftUserChanges(draft) && dismissedSwitchRepo !== '__none__') {
        // oxlint-disable-next-line react/set-state-in-effect
        setPendingSwitchRepo({ repoName: '', label: 'no repository' });
      }
      return;
    }

    const switchingRepo = Boolean(draft.repoKey && draft.repoKey !== state.repoName);
    if (switchingRepo && hasDraftUserChanges(draft)) {
      if (dismissedSwitchRepo !== state.repoName) {
        setPendingSwitchRepo({ repoName: state.repoName, label: state.repoName });
      }
      return;
    }

    const analysisFp = analysisReadyForCurrent ? dna.result.fingerprint : 'pending';
    const key = `${state.repoName}|${analysisFp}|${dna.patternKey || ''}`;
    if (!switchingRepo && appliedAnalysisKeyRef.current === key && draft.generated) return;

    const generated = generateHandoffDraft({
      repoName: state.repoName,
      files: state.files,
      analysis: analysisReadyForCurrent ? dna.result : null,
      detectedMeta: state.detectedMeta,
      ignorePatterns: state.ignorePatterns,
    });
    appliedAnalysisKeyRef.current = key;
    setPendingSwitchRepo(null);
    setDismissedSwitchRepo(null);
    setDraft((prev) => applyGeneratedDraft(
      switchingRepo ? createDraftState(state.repoName) : prev,
      generated,
      { repoKey: state.repoName, expectedRepoKey: activeRepoRef.current },
    ));
  }, [
    state.repoName,
    state.files,
    state.detectedMeta,
    state.ignorePatterns,
    analysisReadyForCurrent,
    dna.result,
    dna.patternKey,
    draft,
    dismissedSwitchRepo,
  ]);

  // Lazy Smart Context reuse: only spin up search worker once user enters a next task.
  const searchAnalysis = analysisReadyForCurrent && debouncedTask.length >= 3 ? dna.result : null;
  const searchRequest = useMemo(() => (
    searchAnalysis
      ? { task: debouncedTask, category: 'Custom task', depth: 1, includeTests: true, includeConfig: true, limit: 12, hints: [] }
      : null
  ), [searchAnalysis, debouncedTask]);
  const search = useSmartSearch(searchAnalysis, state.files, searchRequest, null, false, { skipBaseline: true });
  const recommendations = useMemo(() => (
    searchRequest && search.results?.request === searchRequest
      ? search.results.items
      : EMPTY_LIST
  ), [search.results, searchRequest]);

  const activeSuggestedPaths = useMemo(
    () => recommendations.map((r) => r.path).filter((p) => !draft.excludedSuggested.includes(p)),
    [recommendations, draft.excludedSuggested],
  );

  // The saved plan tells the agent what it may change.
  const scopeStart = state.scope.start;
  const scope = scopeStart && scopeStart.repository === state.repoName ? scopeStart.plan : null;

  // Compute raw preview text first to detect accidental secrets accurately.
  const unscannedMarkdown = useMemo(
    () => buildConsolidatedHandoffMd(draft.model, {
      generated: draft.generated,
      suggestedFiles: activeSuggestedPaths,
      scope,
      maskSecrets: false,
    }),
    [draft.model, draft.generated, activeSuggestedPaths, scope],
  );

  const secretFindings = useMemo(
    () => scanTextForSecrets(unscannedMarkdown, 'HANDOFF.md'),
    [unscannedMarkdown],
  );

  const shouldMask = maskSecrets && secretFindings.length > 0;
  const handoffRedaction = useMemo(
    () => (shouldMask ? redactSecretsDetailed(unscannedMarkdown, 'HANDOFF.md') : { text: unscannedMarkdown, count: 0, changes: [] }),
    [shouldMask, unscannedMarkdown],
  );
  const handoffMarkdown = handoffRedaction.text;

  const privacyStatus = secretFindings.length > 0
    ? (shouldMask
      ? `Local secret scan masked ${secretFindings.length} pattern${secretFindings.length === 1 ? '' : 's'}. Review before sharing.`
      : `Local secret scan found ${secretFindings.length} pattern${secretFindings.length === 1 ? '' : 's'} (unmasked). Review before sharing.`)
    : 'Local secret scan found no known patterns. Manual review still recommended.';

  const packageData = useMemo(
    () => handoffArtifacts(draft.model, createdAt, {
      generated: draft.generated,
      suggestedFiles: activeSuggestedPaths,
      scope,
      maskSecrets: shouldMask,
      privacyStatus,
    }),
    [draft.model, draft.generated, activeSuggestedPaths, scope, shouldMask, privacyStatus, createdAt],
  );

  const stagedSources = Object.values(state.handoffSources || {});
  const jsonSize = packageData.files['handoff.json'].length;
  const tooManyRows = ['tasks', 'decisions', 'restrictions', 'evidence', 'artifacts']
    .some((key) => draft.model[key].length > 300);
  const cannotPackage = jsonSize > IMPORT_LIMIT || tooManyRows;

  function regenerateDraft(forceReset = false) {
    if (!state.repoName) return;
    const generated = generateHandoffDraft({
      repoName: state.repoName,
      files: state.files,
      analysis: analysisReadyForCurrent ? dna.result : null,
      detectedMeta: state.detectedMeta,
      ignorePatterns: state.ignorePatterns,
    });
    appliedAnalysisKeyRef.current = `${state.repoName}|${analysisReadyForCurrent ? dna.result.fingerprint : 'pending'}|${dna.patternKey || ''}`;
    setPendingSwitchRepo(null);
    setDismissedSwitchRepo(null);
    setDraft((prev) => applyGeneratedDraft(prev, generated, {
      repoKey: state.repoName,
      expectedRepoKey: activeRepoRef.current,
      forceReset,
    }));
    setNotice(forceReset
      ? 'Draft reset and regenerated from the current repository.'
      : 'Draft refreshed. Manual edits were preserved.');
  }

  function switchToCurrentRepo() {
    if (!state.repoName) {
      setDraft(createDraftState(''));
      setPendingSwitchRepo(null);
      setDismissedSwitchRepo(null);
      appliedAnalysisKeyRef.current = '';
      setNotice('Started a blank standalone handoff.');
      return;
    }
    const generated = generateHandoffDraft({
      repoName: state.repoName,
      files: state.files,
      analysis: analysisReadyForCurrent ? dna.result : null,
      detectedMeta: state.detectedMeta,
      ignorePatterns: state.ignorePatterns,
    });
    appliedAnalysisKeyRef.current = `${state.repoName}|${analysisReadyForCurrent ? dna.result.fingerprint : 'pending'}|${dna.patternKey || ''}`;
    setPendingSwitchRepo(null);
    setDismissedSwitchRepo(null);
    setDraft(applyGeneratedDraft(createDraftState(state.repoName), generated, {
      repoKey: state.repoName,
      expectedRepoKey: activeRepoRef.current,
      forceReset: true,
    }));
    setNotice(`Draft generated for ${state.repoName}.`);
  }

  function updateModel(key, value) {
    setDraft((prev) => ({ ...prev, model: { ...prev.model, [key]: value } }));
  }

  function updateField(group, key, value) {
    setDraft((prev) => {
      const reportedProvenance = { ...prev.model.reportedProvenance };
      delete reportedProvenance[group + '.' + key];
      return {
        ...prev,
        model: {
          ...prev.model,
          [group]: { ...prev.model[group], [key]: value },
          reportedProvenance,
          provenance: { ...prev.model.provenance, [group + '.' + key]: 'user' },
        },
      };
    });
  }

  function updateRows(group, transform) {
    setDraft((prev) => ({ ...prev, model: { ...prev.model, [group]: transform(prev.model[group]) } }));
  }

  function attachSource(source) {
    if (source.text.length > 100000) {
      setNotice('This artifact exceeds the 100,000 character limit. Export a smaller selection first.');
      return;
    }
    const item = { ...source, id: makeId(), source: 'detected' };
    updateRows('artifacts', (list) => [...list.filter((a) => a.name !== source.name), item]);
    setNotice(`Attached ${source.name} to the handoff package.`);
  }

  function handleAcceptImport(incoming, replace) {
    setDraft((prev) => {
      if (replace) return importedModelToDraft(incoming, prev);
      const merged = mergeHandoff(prev.model, incoming, makeId);
      const nextEdits = { ...prev.edits };
      for (const [sec, text] of Object.entries(incoming.draftSections || {})) {
        if (!nextEdits[sec] && text) {
          nextEdits[sec] = { text, baseContent: null, outdated: false, imported: true };
        }
      }
      const nextDraft = { ...prev, model: merged, edits: nextEdits };
      nextDraft.model = syncModelWithDraft(nextDraft);
      return nextDraft;
    });
    setNotice('Import added as unverified reference material.');
  }

  function openSmartContext() {
    const manual = draft.model.next.files.split(/\r?\n|,/).map((v) => v.trim()).filter((v) => state.files[v]);
    const paths = [...new Set([...manual, ...activeSuggestedPaths.filter((p) => state.files[p])])].slice(0, 100);
    dispatch({
      type: 'SET_SMART_DRAFT',
      draft: {
        task: draft.model.next.objective,
        paths,
        checklist: [draft.model.next.criteria, draft.model.next.verification].filter(Boolean).join('\n'),
      },
    });
  }

  async function handleCopy() {
    const res = await copyToClipboard(handoffMarkdown);
    if (res.ok) {
      setCopied(true);
      setNotice('HANDOFF.md copied to clipboard.');
      setTimeout(() => setCopied(false), 1800);
    } else {
      setNotice(res.error || 'Could not copy to clipboard.');
    }
  }

  function handleDownloadMd() {
    downloadTextFile('HANDOFF.md', handoffMarkdown, 'text/markdown;charset=utf-8');
    setNotice('HANDOFF.md download requested.');
  }

  async function handleZipDownload() {
    setMenuOpen(false);
    setBusyZip(true);
    try {
      downloadBlob('repokit-handoff.zip', await createHandoffZip(packageData.files));
      setNotice('ZIP package download requested.');
    } catch {
      setNotice('The ZIP could not be generated. Individual documents remain available.');
    } finally {
      setBusyZip(false);
    }
  }

  const analysisProgress = !state.repoName
    ? 'Standalone draft'
    : dna.status === 'loading'
      ? (dna.total > 0 ? `Analyzing ${dna.done || 0}/${dna.total} files…` : 'Analyzing repository…')
      : dna.status === 'ready'
        ? `Draft ready · ${draft.generated?.autoFilledCount || 0} auto-filled`
        : ['error', 'cancelled'].includes(dna.status)
          ? (dna.message || 'Analysis unavailable')
          : 'Standalone draft';

  const progressPct = dna.status === 'loading' && dna.total > 0
    ? Math.min(100, Math.round(((dna.done || 0) / dna.total) * 100))
    : 0;

  return (
    <div className="rk-handoff-shell">
      <header className="rk-handoff-header">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Agent Handoff Studio
            </h1>
            <span className="rk-handoff-repo-chip">
              <FolderGit2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="font-mono-code truncate">{state.repoName || 'Standalone'}</span>
            </span>
            <span className="rk-handoff-analysis-status" role="status">
              {dna.status === 'loading' && state.repoName && (
                <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
              )}
              <span>{analysisProgress}</span>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Automatic repository handoff draft ready to review, add your next task, and export as <code className="font-mono-code">HANDOFF.md</code>.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {['error', 'cancelled'].includes(dna.status) && state.repoName && (
            <button type="button" className="rk-dna-button" onClick={dna.retry}>Retry</button>
          )}
          <button
            type="button"
            disabled={!state.repoName || dna.status === 'loading'}
            onClick={() => regenerateDraft(false)}
            className="rk-dna-button inline-flex items-center gap-1.5"
            title="Refresh untouched sections from the current repository while preserving manual edits"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Regenerate Draft</span>
          </button>
        </div>
      </header>

      {dna.status === 'loading' && state.repoName && (
        <div className="rk-handoff-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Repository analysis progress">
          <div style={{ width: `${Math.max(8, progressPct)}%` }} />
        </div>
      )}

      {pendingSwitchRepo && (
        <div role="alert" className="rk-handoff-banner is-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-xs">
            Unsaved handoff changes exist for <strong className="font-mono-code">{draft.repoKey}</strong>. Switch to{' '}
            <strong className="font-mono-code">{pendingSwitchRepo.label}</strong> or keep your current draft?
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" className="rk-dna-button" onClick={switchToCurrentRepo}>
              Switch &amp; regenerate
            </button>
            <button
              type="button"
              className="rk-dna-button"
              onClick={() => {
                setDismissedSwitchRepo(pendingSwitchRepo.repoName || '__none__');
                setPendingSwitchRepo(null);
              }}
            >
              Keep draft
            </button>
          </div>
        </div>
      )}

      {draft.model.repository && state.repoName && draft.model.repository !== state.repoName && !pendingSwitchRepo && (
        <div role="alert" className="rk-handoff-banner is-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-xs">
            This draft is associated with <strong className="font-mono-code">{draft.model.repository}</strong>, while{' '}
            <strong className="font-mono-code">{state.repoName}</strong> is currently loaded.
          </span>
          <button type="button" className="rk-dna-button shrink-0" onClick={switchToCurrentRepo}>
            Switch to {state.repoName}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <SplitWorkspace>
          <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
            {secretFindings.length > 0 && (
              <div role="status" className="rk-handoff-banner is-warn">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-xs">
                  {secretFindings.length} potential secret pattern{secretFindings.length === 1 ? '' : 's'} detected in draft.
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {shouldMask && handoffRedaction.count > 0 && (
                    <button
                      type="button"
                      className="rk-dna-button"
                      onClick={() => setRedactionOpen(true)}
                    >
                      Preview redactions
                    </button>
                  )}
                  <div className="rk-handoff-check shrink-0">
                    <SpringCheck
                      checked={maskSecrets}
                      onChange={setMaskSecrets}
                      label="Mask in export"
                      boxSize={15}
                      boxRadius={4}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--warn-text)"
                      fillColor="var(--warn-solid-bg)"
                      checkColor="var(--warn-solid-text)"
                    />
                  </div>
                </div>
              </div>
            )}

            <HandoffSections
              draft={draft}
              repoLoaded={Boolean(state.repoName)}
              hasAnalysis={Boolean(state.repoName)}
              searchPhase={search.phase}
              recommendations={recommendations}
              excludedSuggested={draft.excludedSuggested}
              onToggleSuggested={(path, checked) => setDraft((prev) => ({
                ...prev,
                excludedSuggested: checked
                  ? prev.excludedSuggested.filter((p) => p !== path)
                  : [...new Set([...prev.excludedSuggested, path])],
              }))}
              onEditSection={(id, text) => setDraft((prev) => editSection(prev, id, text))}
              onResetSection={(id) => {
                setDraft((prev) => resetSection(prev, id));
                setNotice('Section reset to the auto-generated draft.');
              }}
              onRefreshSection={(id) => {
                setDraft((prev) => refreshSection(prev, id));
                setNotice('Section refreshed from the current repository.');
              }}
              onToggleInclude={(id, included) => setDraft((prev) => toggleSectionIncluded(prev, id, included))}
              onApproveInstructions={(approved) => updateModel('instructionsApproved', approved)}
              onDestinationChange={(agent) => updateModel('destinationAgent', agent)}
              onTaskChange={(val) => updateField('next', 'objective', val)}
              onSupportingChange={(val) => setDraft((prev) => {
                const nextDraft = {
                  ...prev,
                  supportingEdit: val,
                  supportingBase: prev.supportingBase ?? prev.generated?.supportingInstructions ?? '',
                };
                nextDraft.model = syncModelWithDraft(nextDraft);
                return nextDraft;
              })}
              onResetSupporting={() => setDraft((prev) => {
                const nextDraft = { ...prev, supportingEdit: null, supportingOutdated: false };
                nextDraft.model = syncModelWithDraft(nextDraft);
                return nextDraft;
              })}
              onOpenSmartContext={openSmartContext}
            />

            <HandoffScope
              protectedText={draft.model.next.protectedFiles || ''}
              protectedImported={draft.model.provenance['next.protectedFiles'] === 'agent-claim'}
              onProtectedChange={(value) => updateField('next', 'protectedFiles', value)}
              analysis={analysisReadyForCurrent ? dna.result : null}
              analysisBusy={Boolean(state.repoName) && !analysisReadyForCurrent && !['error', 'cancelled'].includes(dna.status)}
              onNotice={setNotice}
            />

            <HandoffAdvanced
              model={draft.model}
              stagedSources={stagedSources}
              onUpdateModel={updateModel}
              onUpdateField={updateField}
              onUpdateRows={updateRows}
              onAttachSource={attachSource}
              makeId={makeId}
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="rk-handoff-toolbar" role="toolbar" aria-label="Handoff export actions">
              <div className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  {copied
                    ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
                    : <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy HANDOFF.md'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadMd}
                  className="rk-cta rk-transition inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Download HANDOFF.md</span>
                </button>

                <div ref={menuRef} className="relative shrink-0">
                  <button
                    ref={menuBtnRef}
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((v) => !v)}
                    className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <span>More Options</span>
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {menuOpen && (
                    <div role="menu" aria-label="More handoff options" className="rk-handoff-menu">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={cannotPackage}
                        onClick={() => {
                          setMenuOpen(false);
                          downloadTextFile('handoff.json', packageData.files['handoff.json'], 'application/json');
                          setNotice('handoff.json download requested.');
                        }}
                      >
                        <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export JSON</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busyZip || cannotPackage}
                        onClick={handleZipDownload}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{busyZip ? 'Preparing ZIP…' : 'Export ZIP package'}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuOpen(false); setSectionsOpen(true); }}
                      >
                        <Files className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export individual sections</span>
                      </button>
                      {stagedSources.length > 0 && (
                        <>
                          <div className="rk-handoff-menu-sep" role="separator" />
                          {stagedSources.map((source) => (
                            <button
                              key={source.name}
                              type="button"
                              role="menuitem"
                              onClick={() => { setMenuOpen(false); attachSource(source); }}
                            >
                              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Include: {source.name}</span>
                            </button>
                          ))}
                        </>
                      )}
                      <div className="rk-handoff-menu-sep" role="separator" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuOpen(false); setImportMode('Handoff JSON'); setImportOpen(true); }}
                      >
                        <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Import existing handoff</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuOpen(false); setImportMode('Agent report'); setImportOpen(true); }}
                      >
                        <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Import agent report</span>
                      </button>
                      {state.repoName && (
                        <>
                          <div className="rk-handoff-menu-sep" role="separator" />
                          <button
                            type="button"
                            role="menuitem"
                            className="is-danger"
                            onClick={() => { setMenuOpen(false); setResetOpen(true); }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reset entire draft</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {notice && (
              <p role="status" aria-live="polite" className="px-1 text-xs text-[var(--text-muted)]">
                {notice}
              </p>
            )}

            {cannotPackage && (
              <p role="alert" className="rk-smart-warning">
                Draft exceeds re-importable limits (1 MB JSON or 300 entries per section). Trim content before exporting JSON or ZIP.
              </p>
            )}

            <MarkdownPreview
              title="HANDOFF.md"
              content={handoffMarkdown}
              tokenCounter={activeTokenCounter}
              isExactTokens={isExactMode}
            />
          </div>
        </SplitWorkspace>
      </div>

      <ImportDialog
        open={importOpen}
        initialType={importMode}
        onClose={() => setImportOpen(false)}
        onAccept={handleAcceptImport}
      />
      <ResetConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => regenerateDraft(true)}
      />
      <SectionExportDialog
        open={sectionsOpen}
        files={packageData.files}
        onClose={() => setSectionsOpen(false)}
        onDownload={(name, text) => {
          downloadTextFile(name, text, name.endsWith('.json') ? 'application/json' : 'text/markdown;charset=utf-8');
          setNotice(`${name} download requested.`);
        }}
      />
      <RedactionPreviewDialog
        open={redactionOpen}
        changes={handoffRedaction.changes}
        totalCount={handoffRedaction.count}
        onClose={() => setRedactionOpen(false)}
      />
    </div>
  );
}
