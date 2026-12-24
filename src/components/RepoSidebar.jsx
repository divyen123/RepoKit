import {
  CheckSquare,
  ChevronDown,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  X,
} from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { collectAllFolderPaths, filterTree } from '../core/fileTree.js';
import { DEFAULT_IGNORE_PATTERNS } from '../core/ignoreRules.js';
import VirtualFileTree from './VirtualFileTree.jsx';

export default function RepoSidebar({ isOpen = false, onClose, width = 300, embedded = false }) {
  const {
    state,
    dispatch,
    applyIgnorePatterns,
    totalFlaggedInRepo,
    fileTokenCounts,
  } = useWorkspace();

  const [ignoreOpen, setIgnoreOpen] = useState(false);
  const ignoreId = useId();
  const [newPattern, setNewPattern] = useState('');
  const [isMobile, setIsMobile] = useState(() => !embedded && window.matchMedia('(max-width: 1023px)').matches);
  const searchInputRef = useRef(null);
  const sidebarRef = useRef(null);
  const treeScrollRef = useRef(null);
  const deferredSearch = useDeferredValue(state.treeSearch);

  useEffect(() => {
    if (embedded) return;
    const query = window.matchMedia('(max-width: 1023px)');
    const update = (event) => setIsMobile(event.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [embedded]);

  useEffect(() => {
    if (isMobile && isOpen) searchInputRef.current?.focus();
  }, [isMobile, isOpen]);

  function handleDrawerKeyDown(event) {
    if (!isMobile || !isOpen || event.key !== 'Tab') return;
    const focusable = Array.from(sidebarRef.current?.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), [tabindex="0"]',
    ) || []).filter((element) => !element.closest('[inert]'));
    if (!focusable.length) return;
    if (event.shiftKey && document.activeElement === focusable[0]) {
      event.preventDefault();
      focusable.at(-1)?.focus();
    } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
      event.preventDefault();
      focusable[0]?.focus();
    }
  }

  const checkedSet = useMemo(() => new Set(state.checkedPaths), [state.checkedPaths]);
  const visibleTree = useMemo(
    () => filterTree(state.tree, deferredSearch),
    [state.tree, deferredSearch],
  );
  const expandedSet = useMemo(() => {
    if (deferredSearch.trim()) {
      return new Set(collectAllFolderPaths(visibleTree));
    }
    return new Set(state.expandedFolders);
  }, [deferredSearch, visibleTree, state.expandedFolders]);

  const fileCount = useMemo(() => Object.keys(state.files).length, [state.files]);

  function handleSelectSafeAll() {
    const safePaths = Object.values(state.files)
      .filter((f) => !f.isSecretFile && f.secrets.length === 0)
      .map((f) => f.path);
    dispatch({ type: 'SET_CHECKED_PATHS', paths: safePaths });
  }

  function handleClearAll() {
    dispatch({ type: 'SET_CHECKED_PATHS', paths: [] });
  }

  function handleAddPattern(event) {
    event.preventDefault();
    const cleaned = newPattern.trim();
    if (!cleaned) return;
    const exists = state.ignorePatterns.some((p) => p.toLowerCase() === cleaned.toLowerCase());
    if (!exists) {
      applyIgnorePatterns([...state.ignorePatterns, cleaned]);
    }
    setNewPattern('');
  }

  function handleRemovePattern(pattern) {
    const next = state.ignorePatterns.filter((p) => p !== pattern);
    applyIgnorePatterns(next.length > 0 ? next : DEFAULT_IGNORE_PATTERNS);
  }

  function handleResetIgnore() {
    applyIgnorePatterns(DEFAULT_IGNORE_PATTERNS);
  }

  return (
    <aside
      ref={sidebarRef}
      inert={isMobile && !isOpen}
      aria-hidden={isMobile && !isOpen ? true : undefined}
      onKeyDown={handleDrawerKeyDown}
      style={{ '--sidebar-width': `${width}px` }}
      role={!embedded && isOpen ? 'dialog' : undefined}
      aria-modal={!embedded && isOpen ? 'true' : undefined}
      aria-label="Repository files"
      className={embedded
        ? 'flex h-full min-h-0 w-full flex-col bg-[var(--bg-panel)]'
        : `rk-transition rk-sidebar fixed inset-y-0 left-0 z-40 flex h-full w-[300px] max-w-[85vw] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] lg:static lg:z-auto lg:translate-x-0 ${
          isOpen ? 'rk-drawer-shadow translate-x-0' : '-translate-x-full'
        }`}
    >
      {!embedded && (
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 lg:hidden">
        <span className="text-xs font-semibold text-[var(--text-primary)]">Repository Files</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close file tree drawer"
          className="rk-transition rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      )}

      <div className="flex flex-col border-b border-[var(--border-subtle)] p-3">
        <div className="relative mb-2.5">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={state.treeSearch}
            onChange={(e) => dispatch({ type: 'SET_TREE_SEARCH', query: e.target.value })}
            placeholder="Filter files…"
            aria-label="Filter files in repository tree"
            className="rk-transition w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] py-1.5 pl-8 pr-14 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
          />
          {state.treeSearch ? (
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_TREE_SEARCH', query: '' })}
              aria-label="Clear file filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSelectSafeAll}
              disabled={fileCount === 0}
              className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              title="Select all files without secret warnings"
            >
              <CheckSquare className="h-3 w-3" aria-hidden="true" />
              <span>Select safe</span>
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              disabled={state.checkedPaths.length === 0}
              className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Square className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIgnoreOpen((prev) => !prev)}
            aria-expanded={ignoreOpen}
            aria-controls={ignoreId}
            className={`rk-transition rk-disclosure-trigger inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium ${
              ignoreOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Settings2 className="h-3 w-3" aria-hidden="true" />
            <span>Ignore</span>
            <ChevronDown className={`rk-disclosure-chevron h-3 w-3 ${ignoreOpen ? 'is-open' : ''}`} aria-hidden="true" />
          </button>
        </div>

        <div id={ignoreId} className="rk-disclosure" data-open={ignoreOpen} inert={!ignoreOpen} aria-hidden={!ignoreOpen}>
          <div className="rk-disclosure-content">
          <div className="rk-ignore-panel space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Ignore patterns</h3>
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs leading-snug text-[var(--text-muted)]">
                Skipped before reading so large repos stay fast.
              </p>
              <button
                type="button"
                onClick={handleResetIgnore}
                title="Reset to default ignore patterns"
                className="rk-transition inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>

            <div className="rk-scroll flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-0.5">
              {state.ignorePatterns.map((pattern) => (
                <span
                  key={pattern}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] py-0.5 pl-2 pr-1 font-mono-code text-[11px] text-[var(--text-secondary)]"
                >
                  <span>{pattern}</span>
                  <button
                    type="button"
                    onClick={() => handleRemovePattern(pattern)}
                    aria-label={`Remove ignore pattern ${pattern}`}
                    className="rk-transition rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>

            <form onSubmit={handleAddPattern} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                placeholder="Add pattern (e.g. *.log)"
                aria-label="Add ignore pattern"
                className="font-mono-code min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
              />
              <button
                type="submit"
                disabled={!newPattern.trim()}
                aria-label="Add ignore pattern"
                className="rk-transition inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          </div>
          </div>
        </div>
      </div>

      <div ref={treeScrollRef} className="rk-scroll min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        {state.isLoadingRepo ? (
          <div role="status" className="p-4 text-center text-xs text-[var(--text-muted)]">
            Scanning folder locally…
          </div>
        ) : visibleTree.length === 0 ? (
          <div className="p-5 text-center text-xs text-[var(--text-muted)]">
            No files match &ldquo;{state.treeSearch}&rdquo;.
          </div>
        ) : (
          <VirtualFileTree
            scrollRef={treeScrollRef}
            tree={visibleTree}
            expandedSet={expandedSet}
            checkedSet={checkedSet}
            files={state.files}
            tokenCounts={fileTokenCounts}
            dispatch={dispatch}
            search={deferredSearch}
          />
        )}
      </div>

      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-2 text-xs text-[var(--text-muted)]">
        <div className="rk-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium text-[var(--text-primary)]">{fileCount} loaded</span>
          <span aria-hidden="true">·</span>
          <span>{state.loadStats.ignoredCount.toLocaleString()} ignored</span>
          {state.loadStats.skippedBinary > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{state.loadStats.skippedBinary} binary</span>
            </>
          )}
          {state.loadStats.skippedTooLarge > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[var(--warn-text)]">
                {state.loadStats.skippedTooLarge} &gt;500 KB
              </span>
            </>
          )}
          {totalFlaggedInRepo > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[var(--err-text)]">
                {totalFlaggedInRepo} flagged
              </span>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
