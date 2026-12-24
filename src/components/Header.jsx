import {
  Database,
  FlaskConical,
  FolderGit2,
  FolderOpen,
  FolderSync,
  KeyRound,
  Loader2,
  Menu,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { DEFAULT_IGNORE_PATTERNS } from '../core/ignoreRules.js';
import { getSuiteById, SUITES } from '../core/suites.js';
import GlideSelect from './GlideSelect.jsx';
import RequestLogPopover from './RequestLogPopover.jsx';
import RuntimeUsagePopover from './RuntimeUsagePopover.jsx';
import ServerStatusPopover from './ServerStatusPopover.jsx';
import SpringCheck from './SpringCheck.jsx';
import ThemeToggle from './ThemeToggle.jsx';

const IS_MAC = /mac/i.test(navigator.platform || navigator.userAgent);
const SUITE_ICONS = {
  'folder-git': FolderGit2,
  flask: FlaskConical,
  'shield-key': KeyRound,
  database: Database,
};

export default function Header({
  onGoHome,
  onOpenProject,
  onToggleNav,
  navOpen,
  navButtonRef,
  theme,
  onToggleTheme,
  activeSuite = 'hub',
  onSelectSuite,
  onOpenSearch,
  headerExtras = null,
  headerRightExtras = null,
  showNavToggle = true,
}) {
  const {
    state,
    dispatch,
    canUseDirectoryPicker,
    loadSampleRepo,
    clearRepo,
    applyIgnorePatterns,
    setUseExactTokenizer,
  } = useWorkspace();
  const analysis = useSharedAnalysis();
  const [serverOpen, setServerOpen] = useState(false);
  const [perfOpen, setPerfOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const serverRef = useRef(null);
  const serverButtonRef = useRef(null);
  const perfRef = useRef(null);
  const perfButtonRef = useRef(null);
  const settingsRef = useRef(null);
  const settingsButtonRef = useRef(null);
  const closeRepoRef = useRef(null);
  const closeRepoButtonRef = useRef(null);
  const cancelCloseButtonRef = useRef(null);

  useEffect(() => {
    if (confirmCloseOpen) cancelCloseButtonRef.current?.focus();
  }, [confirmCloseOpen]);

  useEffect(() => {
    if (!serverOpen && !perfOpen && !settingsOpen && !confirmCloseOpen) return;
    function handlePointerDown(event) {
      if (serverOpen && !serverRef.current?.contains(event.target)) setServerOpen(false);
      if (perfOpen && !perfRef.current?.contains(event.target)) setPerfOpen(false);
      if (settingsOpen && !settingsRef.current?.contains(event.target)) setSettingsOpen(false);
      if (confirmCloseOpen && !closeRepoRef.current?.contains(event.target)) setConfirmCloseOpen(false);
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (serverOpen) { setServerOpen(false); serverButtonRef.current?.focus(); }
        if (perfOpen) { setPerfOpen(false); perfButtonRef.current?.focus(); }
        if (settingsOpen) { setSettingsOpen(false); settingsButtonRef.current?.focus(); }
        if (confirmCloseOpen) { setConfirmCloseOpen(false); closeRepoButtonRef.current?.focus(); }
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [serverOpen, perfOpen, settingsOpen, confirmCloseOpen]);

  const projectOptions = [
    {
      value: 'load',
      searchText: 'Load repository',
      label: (
        <span className="inline-flex items-center gap-2">
          <FolderOpen size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>Load repository</span>
        </span>
      ),
    },
    ...(canUseDirectoryPicker ? [{
      value: 'writable',
      searchText: 'Open writable folder',
      label: (
        <span className="inline-flex items-center gap-2">
          <FolderSync size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>Open writable folder</span>
        </span>
      ),
    }] : []),
    {
      value: 'demo',
      searchText: 'Try demo project',
      label: (
        <span className="inline-flex items-center gap-2">
          <Sparkles size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>Try demo project</span>
        </span>
      ),
    },
  ];

  function handleProjectAction(action) {
    if (action === 'load' || action === 'writable') onOpenProject();
    else if (action === 'demo') loadSampleRepo();
  }

  const currentSuite = getSuiteById(activeSuite);
  const CurrentSuiteIcon = SUITE_ICONS[currentSuite.icon] || FolderGit2;
  const suiteOptions = SUITES.map((suite) => {
    const SuiteIcon = SUITE_ICONS[suite.icon] || FolderGit2;
    return {
      value: suite.id,
      searchText: suite.title,
      tag: suite.badge,
      label: (
        <span className="inline-flex items-center gap-2">
          <SuiteIcon size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>{suite.shortLabel}</span>
        </span>
      ),
    };
  });
  const isHub = activeSuite === 'hub';

  return (
    <header className="rk-global-header">
      <div className="flex min-w-0 items-center gap-2">
        {showNavToggle && (
          <button
            ref={navButtonRef}
            type="button"
            onClick={onToggleNav}
            aria-label="Toggle module navigation"
            aria-expanded={navOpen}
            className="rk-ws-icon-btn rk-nav-toggle-btn"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onGoHome}
          aria-label="RepoKit home"
          title="Go to home"
          className="rk-transition flex shrink-0 items-center rounded-md px-1 py-0.5 hover:bg-[var(--bg-hover)]"
        >
          <span className="rk-wordmark text-sm text-[var(--text-primary)]">RepoKit</span>
        </button>

        {onSelectSuite && (
          <div className="shrink-0">
            <GlideSelect
              options={suiteOptions}
              value={activeSuite}
              onChange={(nextSuite) => onSelectSuite(nextSuite)}
              onOpenChange={(isOpen) => {
                if (isOpen) {
                  setPerfOpen(false);
                  setSettingsOpen(false);
                  setConfirmCloseOpen(false);
                }
              }}
              ariaLabel="Switch RepoKit module"
              showTags
              size="sm"
              radius={9}
              menuWidth={248}
              surfaceColor="var(--bg-card)"
              highlightColor="var(--bg-hover)"
              className="rk-suite-glide"
              triggerContent={(
                <>
                  <CurrentSuiteIcon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                  <span className="max-w-[140px] truncate text-[var(--text-primary)] sm:max-w-[180px]">
                    {currentSuite.shortLabel}
                  </span>
                </>
              )}
            />
          </div>
        )}

        {headerExtras}

        {isHub && state.repoName && (
          <div className="min-w-0">
            <GlideSelect
              options={projectOptions}
              value=""
              onChange={handleProjectAction}
              onOpenChange={(isOpen) => {
                if (isOpen) {
                  setPerfOpen(false);
                  setSettingsOpen(false);
                  setConfirmCloseOpen(false);
                }
              }}
              ariaLabel={`Project actions for ${state.repoName}`}
              showChecks={false}
              showTags={false}
              size="sm"
              radius={9}
              menuWidth={214}
              surfaceColor="var(--bg-card)"
              highlightColor="var(--bg-hover)"
              className="rk-repo-glide"
              triggerContent={(
                <>
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="max-w-[140px] truncate font-mono-code text-[var(--text-primary)] sm:max-w-[200px]">
                    {state.repoName}
                  </span>
                  {state.isSampleRepo && (
                    <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1 py-0.5 text-[10px] font-medium leading-none text-[var(--accent-text)]">
                      demo
                    </span>
                  )}
                  {state.isWritableFolder && (
                    <span
                      title="Writable folder connected for direct saving"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok-text)]"
                      aria-label="Writable folder connected"
                    />
                  )}
                </>
              )}
            />
          </div>
        )}

        {isHub && state.repoName && analysis && (
          <div className="hidden items-center gap-1.5 pl-1 text-xs text-[var(--text-muted)] md:flex" role="status">
            {analysis.status === 'loading' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
                <span className="rk-nums">Analyzing {analysis.done || 0}/{analysis.total || 0}</span>
              </>
            ) : analysis.status === 'ready' ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-text)]" aria-hidden="true" />
                <span>Analysis ready</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={analysis.retry}
                className="text-xs font-medium text-[var(--warn-text)] hover:underline"
              >
                {analysis.message || 'Analysis paused'} · Retry
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {headerRightExtras}
        <button type="button" className="rk-search-btn" onClick={onOpenSearch} aria-label="Search everything" title="Search files, columns, env keys, prompts and actions" aria-keyshortcuts="Control+K Meta+K">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden xl:inline">Search</span>
          <kbd className="hidden lg:inline">{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
        <ServerStatusPopover
          open={serverOpen}
          onToggle={() => { setPerfOpen(false); setSettingsOpen(false); setConfirmCloseOpen(false); setServerOpen((v) => !v); }}
          containerRef={serverRef}
          buttonRef={serverButtonRef}
        />

        <RequestLogPopover />

        <RuntimeUsagePopover
          open={perfOpen}
          onToggle={() => { setServerOpen(false); setSettingsOpen(false); setConfirmCloseOpen(false); setPerfOpen((v) => !v); }}
          onClose={() => { setPerfOpen(false); perfButtonRef.current?.focus(); }}
          files={state.files}
          analysis={analysis}
          exactTokenizerStatus={state.exactTokenizerStatus}
          containerRef={perfRef}
          buttonRef={perfButtonRef}
        />

        <div ref={settingsRef} className="relative">
          <button
            ref={settingsButtonRef}
            type="button"
            aria-label="Workspace settings"
            aria-expanded={settingsOpen}
            aria-controls="workspace-settings"
            title="Settings"
            onClick={() => { setServerOpen(false); setPerfOpen(false); setConfirmCloseOpen(false); setSettingsOpen(!settingsOpen); }}
            className="rk-ws-icon-btn"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {settingsOpen && (
            <div id="workspace-settings" className="rk-header-popover rk-header-popover-panel right-0 w-64">
              <p className="text-xs font-semibold text-[var(--text-primary)]">Workspace Settings</p>
              <div className="mt-2.5 space-y-2.5">
                <SpringCheck
                  checked={Boolean(state.packer.useExactTokenizer)}
                  disabled={state.exactTokenizerStatus === 'loading'}
                  onChange={(next) => setUseExactTokenizer(next)}
                  align="top"
                  boxSize={16}
                  boxRadius={5}
                  fontSize={12}
                  rowHeight={24}
                  color="var(--text-secondary)"
                  className="w-full"
                  label={(
                    <span>
                      <strong className="font-medium text-[var(--text-primary)]">Exact tokenizer</strong>
                      <small className="block font-normal text-[var(--text-muted)]">Offline cl100k_base chunk (~500 KB)</small>
                    </span>
                  )}
                />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Packer format</span>
                  <div className="rk-preview-switch" role="group" aria-label="Default bundle format">
                    {['xml', 'markdown'].map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        aria-pressed={state.packer.format === fmt}
                        onClick={() => dispatch({ type: 'UPDATE_PACKER', patch: { format: fmt } })}
                      >
                        {fmt === 'xml' ? 'XML' : 'MD'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-xs">
                  <span className="text-[var(--text-muted)]">{state.ignorePatterns.length} ignore rules</span>
                  <button
                    type="button"
                    onClick={() => applyIgnorePatterns(DEFAULT_IGNORE_PATTERNS)}
                    className="rk-ws-ghost-btn inline-flex items-center gap-1"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset ignores</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <ThemeToggle theme={theme} onToggle={onToggleTheme} />

        {isHub && state.repoName && (
          <div ref={closeRepoRef} className="relative">
            <button
              ref={closeRepoButtonRef}
              type="button"
              onClick={() => { setServerOpen(false); setPerfOpen(false); setSettingsOpen(false); setConfirmCloseOpen((v) => !v); }}
              aria-label="Close repository"
              aria-expanded={confirmCloseOpen}
              aria-controls="close-repo-confirm"
              title="Close repository"
              className="rk-ws-icon-btn rk-close-repo-btn"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {confirmCloseOpen && (
              <div
                id="close-repo-confirm"
                role="alertdialog"
                aria-labelledby="close-repo-confirm-title"
                className="rk-header-popover rk-header-popover-panel right-0 w-56"
              >
                <p id="close-repo-confirm-title" className="text-xs font-semibold text-[var(--text-primary)]">
                  Close repository?
                </p>
                <p className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                  {state.repoName}
                </p>
                <div className="mt-2.5 flex justify-end gap-1.5">
                  <button
                    ref={cancelCloseButtonRef}
                    type="button"
                    onClick={() => { setConfirmCloseOpen(false); closeRepoButtonRef.current?.focus(); }}
                    className="rk-dna-button px-2 py-1 text-[11px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => { setConfirmCloseOpen(false); clearRepo(); }}
                    className="rk-handoff-danger-btn px-2 py-1 text-[11px]"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
