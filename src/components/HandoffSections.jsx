import {
  ArrowRightCircle,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  History,
  Layers,
  Network,
  RefreshCw,
  RotateCcw,
  Scale,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { AGENTS, getSectionView, SECTION_META } from '../core/handoff/model.js';
import SpringCheck from './SpringCheck.jsx';
import GlideSelect from './GlideSelect.jsx';

const SECTION_ICONS = {
  overview: FileText,
  stack: Layers,
  architecture: Network,
  timeline: History,
  decisions: Scale,
  instructions: ScrollText,
  verification: CheckCircle2,
  next: ArrowRightCircle,
};

const STATUS_LABELS = {
  auto: 'Auto-filled',
  edited: 'Edited',
  outdated: 'Review suggested',
  review: 'Review suggested',
  empty: 'Not available',
  excluded: 'Excluded',
};

const PLACEHOLDERS = {
  overview: 'Summarize project name, purpose, and key capabilities…',
  stack: 'List languages, frameworks, runtime, build tools, libraries, and test tools…',
  architecture: 'Describe key directories, entry points, modules, and dependency relationships…',
  timeline: 'Document known milestones or detected functionality (avoid inventing dates)…',
  decisions: 'Record documented architectural decisions or observed choices…',
  instructions: 'Add coding conventions, constraints, and rules to include in HANDOFF.md…',
  verification: 'List build, lint, test commands (Not verified unless executed), known issues, and TODOs…',
};

export default function HandoffSections({
  draft,
  repoLoaded,
  hasAnalysis,
  searchPhase,
  recommendations,
  excludedSuggested,
  onToggleSuggested,
  onEditSection,
  onResetSection,
  onRefreshSection,
  onToggleInclude,
  onApproveInstructions,
  onDestinationChange,
  onTaskChange,
  onSupportingChange,
  onResetSupporting,
  onOpenSmartContext,
}) {
  const [confirmRefreshId, setConfirmRefreshId] = useState(null);

  function handleRefreshClick(id, isEdited) {
    if (isEdited && confirmRefreshId !== id) {
      setConfirmRefreshId(id);
      return;
    }
    setConfirmRefreshId(null);
    onRefreshSection(id);
  }

  return (
    <section aria-label="Handoff sections" className="rk-handoff-sections">
      {SECTION_META.map((meta) => {
        const Icon = SECTION_ICONS[meta.id] || FileText;
        const view = getSectionView(draft, meta.id);
        const isNext = meta.id === 'next';
        const isInstructions = meta.id === 'instructions';
        const statusLabel = view.isOutdated ? 'Edited · Outdated' : (STATUS_LABELS[view.status] || 'Not available');
        const activeSuggested = recommendations.filter((r) => !excludedSuggested.includes(r.path));

        return (
          <details
            key={meta.id}
            className={`rk-handoff-accordion ${!view.isIncluded ? 'is-excluded' : ''}`}
            open={meta.id === 'overview' || undefined}
          >
            <summary className="rk-handoff-summary">
              <ChevronRight className="rk-handoff-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="rk-handoff-summary-title">{meta.title}</span>
              <span className={`rk-handoff-status is-${view.status}`}>{statusLabel}</span>
            </summary>

            <div className="rk-handoff-panel">
              {isNext ? (
                <div className="space-y-3">
                  <div className="rk-handoff-next-grid">
                    <div className="rk-handoff-field">
                      <label htmlFor="handoff-destination-agent">Destination agent</label>
                      <GlideSelect
                        id="handoff-destination-agent"
                        ariaLabel="Destination agent"
                        options={AGENTS}
                        value={draft.model.destinationAgent}
                        onChange={onDestinationChange}
                        size="sm"
                        radius={8}
                        menuWidth={200}
                        className="w-full"
                      />
                    </div>
                    <div className="rk-handoff-field rk-handoff-next-task">
                      <label htmlFor="handoff-next-task">Next task <span className="font-normal text-[var(--text-muted)]">(optional)</span></label>
                      <textarea
                        id="handoff-next-task"
                        rows={3}
                        value={draft.model.next.objective}
                        onChange={(e) => onTaskChange(e.target.value)}
                        placeholder="Describe what the next AI agent should implement, fix or improve."
                        aria-describedby="handoff-next-task-example"
                      />
                      <p id="handoff-next-task-example" className="rk-handoff-hint">
                        Example: Improve the mobile layout of the application and fix repository analysis performance issues.
                      </p>
                    </div>
                  </div>

                  {repoLoaded && draft.model.next.objective.trim().length >= 3 && (
                    <details className="rk-handoff-subdisclosure">
                      <summary>
                        <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
                        <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                        <span>
                          Suggested relevant files ({activeSuggested.length}
                          {searchPhase === 'indexing' ? ' · searching…' : ''})
                        </span>
                      </summary>
                      <div className="rk-handoff-subbody">
                        {searchPhase === 'indexing' && (
                          <p className="rk-handoff-hint" role="status">Ranking relevant files via Smart Context…</p>
                        )}
                        {searchPhase === 'ready' && recommendations.length === 0 && (
                          <p className="rk-handoff-hint">No strong file matches found for this task wording.</p>
                        )}
                        {recommendations.length > 0 && (
                          <div className="rk-handoff-file-chips">
                            {recommendations.slice(0, 12).map((rec) => {
                              const checked = !excludedSuggested.includes(rec.path);
                              return (
                                <div key={rec.path} className="rk-handoff-file-option">
                                  <SpringCheck
                                    checked={checked}
                                    onChange={(next) => onToggleSuggested(rec.path, next)}
                                    boxSize={15}
                                    boxRadius={4}
                                    fontSize={12}
                                    rowHeight={20}
                                    color="var(--text-secondary)"
                                    className="rk-sc-flex w-full"
                                    label={(
                                      <>
                                        <span className="font-mono-code min-w-0 flex-1 truncate">{rec.path}</span>
                                        <small>{rec.kind === 'direct' ? 'match' : 'dep'}</small>
                                      </>
                                    )}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {draft.model.next.objective.trim() && (
                          <button
                            type="button"
                            className="rk-handoff-text-btn mt-2"
                            onClick={onOpenSmartContext}
                          >
                            Open task in Smart Context
                          </button>
                        )}
                      </div>
                    </details>
                  )}

                  <details className="rk-handoff-subdisclosure">
                    <summary>
                      <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Supporting task instructions
                        {draft.supportingEdit !== null ? ' (edited)' : ' (auto-prepared)'}
                      </span>
                    </summary>
                    <div className="rk-handoff-subbody">
                      <label className="sr-only" htmlFor="handoff-supporting-instructions">
                        Supporting task instructions
                      </label>
                      <textarea
                        id="handoff-supporting-instructions"
                        rows={7}
                        value={draft.supportingEdit !== null ? draft.supportingEdit : (draft.generated?.supportingInstructions || draft.model.supportingInstructions || '')}
                        onChange={(e) => onSupportingChange(e.target.value)}
                        className="font-mono-code"
                      />
                      {draft.supportingEdit !== null && (
                        <button
                          type="button"
                          className="rk-handoff-text-btn mt-1.5"
                          onClick={onResetSupporting}
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Reset supporting instructions</span>
                        </button>
                      )}
                    </div>
                  </details>
                </div>
              ) : (
                <>
                  <p className="rk-handoff-source">{view.sourceNote}</p>
                  {isInstructions && view.text.trim() && (
                    <div className="rk-handoff-approval">
                      <SpringCheck
                        checked={draft.model.instructionsApproved}
                        onChange={(next) => onApproveInstructions(next)}
                        align="top"
                        boxSize={15}
                        boxRadius={4}
                        fontSize={11.5}
                        rowHeight={20}
                        color="var(--warn-text)"
                        fillColor="var(--warn-solid-bg)"
                        checkColor="var(--warn-solid-text)"
                        className="w-full"
                        label="Approve these instructions for inclusion in HANDOFF.md (treat imported rules as untrusted until reviewed)"
                      />
                    </div>
                  )}
                  <label className="sr-only" htmlFor={`handoff-section-${meta.id}`}>
                    {meta.title} Markdown content
                  </label>
                  <textarea
                    id={`handoff-section-${meta.id}`}
                    rows={meta.id === 'overview' ? 7 : 6}
                    value={view.text}
                    onChange={(e) => onEditSection(meta.id, e.target.value)}
                    placeholder={PLACEHOLDERS[meta.id] || 'Add Markdown content…'}
                    className="rk-handoff-textarea font-mono-code"
                  />
                </>
              )}

              <div className="rk-handoff-section-actions">
                {!isNext && (
                  <>
                    <button
                      type="button"
                      className="rk-handoff-text-btn"
                      disabled={!view.isEdited}
                      onClick={() => { setConfirmRefreshId(null); onResetSection(meta.id); }}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Reset section</span>
                    </button>
                    {hasAnalysis && (
                      <button
                        type="button"
                        className="rk-handoff-text-btn"
                        onClick={() => handleRefreshClick(meta.id, view.isEdited)}
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {confirmRefreshId === meta.id ? 'Confirm overwrite edits?' : 'Refresh from repository'}
                        </span>
                      </button>
                    )}
                    {confirmRefreshId === meta.id && (
                      <button
                        type="button"
                        className="rk-handoff-text-btn"
                        onClick={() => setConfirmRefreshId(null)}
                      >
                        Cancel
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="rk-handoff-text-btn ml-auto"
                  aria-pressed={!view.isIncluded}
                  onClick={() => onToggleInclude(meta.id, !view.isIncluded)}
                >
                  {view.isIncluded ? (
                    <>
                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                      <span>Exclude</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      <span>Include</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </details>
        );
      })}
    </section>
  );
}
