import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Database, Download, FlaskConical, KeyRound, RotateCcw, Sparkles, Upload } from 'lucide-react';
import AgentsMdTab from './components/AgentsMdTab.jsx';
import AttentionTab from './components/AttentionTab.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import DropOverlay from './components/DropOverlay.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Header from './components/Header.jsx';
import McpTab from './components/McpTab.jsx';
import ModuleNavSidebar from './components/ModuleNavSidebar.jsx';
import OpenFolderDialog from './components/OpenFolderDialog.jsx';
import PackerTab from './components/PackerTab.jsx';
import PinBar from './components/PinBar.jsx';
import ProjectLoadingStatus from './components/ProjectLoadingStatus.jsx';
import StatusBar from './components/StatusBar.jsx';
import { SUITE_ICONS } from './components/suiteIcons.js';
import WelcomeView from './components/WelcomeView.jsx';
import PromptKeysPopover from './modules/prompt-eval/PromptKeysPopover.jsx';
import { AnalysisContext } from './context/AnalysisContext.js';
import { FollowContext, TraceContext } from './context/FollowContext.js';
import { SuiteLink } from './context/SuiteLink.js';
import { SaasProvider } from './context/SaasContext.jsx';
import { useSaas } from './context/useSaas.js';
import { WorkspaceProvider } from './context/WorkspaceContext.jsx';
import { useWorkspace } from './context/useWorkspace.js';
import { buildAttention } from './core/attention.js';
import { readDrop } from './core/fileSystem.js';
import { columnTarget, envTarget, makePin } from './core/pin.js';
import { getSuiteById, HUB_TABS, SUITE_IDS, SUITES, suitesOf } from './core/suites.js';
import { useFollowState } from './hooks/useFollowState.js';
import { useRepositoryAnalysis } from './hooks/useRepositoryAnalysis.js';
import { usePageRelay } from './hooks/usePageRelay.js';
import { useLeaveWarning, usePlace } from './hooks/usePlace.js';
import { useScopeResult } from './hooks/useScopeResult.js';
import { useTheme } from './hooks/useTheme.js';
import { useTraceAnalysis } from './hooks/useTraceAnalysis.js';

const RepositoryDNA = lazy(() => import('./components/RepositoryDNA.jsx'));
const SmartContext = lazy(() => import('./components/SmartContext.jsx'));
const ReadinessAuditor = lazy(() => import('./components/ReadinessAuditor.jsx'));
const ChangeImpactAnalyzer = lazy(() => import('./components/ChangeImpactAnalyzer.jsx'));
const HandoffStudio = lazy(() => import('./components/HandoffStudio.jsx'));
const PromptEvalSuite = lazy(() => import('./modules/prompt-eval/PromptEvalSuite.jsx'));
const TeamEnvSuite = lazy(() => import('./modules/team-env/TeamEnvSuite.jsx'));
const DbSchemaSuite = lazy(() => import('./modules/db-schema/DbSchemaSuite.jsx'));
const FrontendSuites = lazy(() => import('./modules/frontend/FrontendSuites.jsx'));
const FRONTEND_IDS = suitesOf('frontend').map(({ id }) => id), PAGE_IDS = suitesOf('frontend').filter(({ showsPages }) => showsPages).map(({ id }) => id);
/** The modules that work in the browser alone. They all get the open project and the same links. */
const LOCAL_SUITES = {
  outage: lazy(() => import('./modules/outage-lab/OutageLabSuite.jsx')),
  rehearsal: lazy(() => import('./modules/migration-rehearsal/MigrationRehearsalSuite.jsx')),
  growth: lazy(() => import('./modules/growth-lab/GrowthLabSuite.jsx')),
};

function LazyPanel({ active, fallback, children }) {
  const [visited, setVisited] = useState(false);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (active) setVisited(true);
  }, [active]);
  return (active || visited) && <Suspense fallback={<p role="status" className="p-4 text-xs text-[var(--text-muted)]">{fallback}</p>}>{children}</Suspense>;
}

function TabPanel({ id, activeTab, children }) {
  const isActive = activeTab === id, { label } = HUB_TABS.find((tab) => tab.id === id);
  return (
    <div
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      hidden={!isActive}
      className="h-full min-h-0"
    >
      <div className="flex h-full min-h-0 flex-col"><ErrorBoundary name={label} resetKey={isActive}>{children}</ErrorBoundary></div>
    </div>
  );
}

/** A visited suite stays mounted while hidden, so following a link to the impact map loses no work. */
function SuitePanel({ name, active, children }) {
  return (
    <div hidden={!active} className="h-full min-h-0">
      <ErrorBoundary name={name} resetKey={active}><LazyPanel active={active} fallback="Loading module…">{children}</LazyPanel></ErrorBoundary>
    </div>
  );
}

function SchemaHeaderMeta({ liveActive, mongo }) {
  const { isConnected } = useSaas();
  const badge = liveActive
    ? 'PostgreSQL · Live Database'
    : isConnected
      ? 'PostgreSQL · Server Connected'
      : 'PostgreSQL · Local DDL Mode';
  return (
    <div className="flex min-w-0 items-center gap-2 pl-1">
      <Database className="h-4 w-4 shrink-0 text-[var(--info-text)]" aria-hidden="true" />
      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">Visual Database Schema</span>
      <span className="hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-muted)] md:inline-flex">
        {mongo ? 'MongoDB' : badge}
      </span>
    </div>
  );
}

function TeamEnvHeaderMeta() {
  return (
    <div className="flex min-w-0 items-center gap-2 pl-1">
      <KeyRound className="h-4 w-4 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">Team .env</span>
      <span className="hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-muted)] xl:inline-flex">
        Local Matrix · In-memory only
      </span>
    </div>
  );
}

/** The title of a suite that works on the open project without a server. */
function LocalHeaderMeta({ suite }) {
  const Icon = SUITE_ICONS[suite.icon];
  return (
    <div className="flex min-w-0 items-center gap-2 pl-1">
      <Icon className="h-4 w-4 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{suite.title}</span>
      <span className="hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-muted)] md:inline-flex">
        Read in your browser
      </span>
    </div>
  );
}

function PromptHeaderMeta({ stats }) {
  const { isConnected, serverStatus } = useSaas();
  const badge = isConnected
    ? `PostgreSQL · ${stats ? `${stats.saved} saved · ${stats.runs} runs` : 'Server Connected'}`
    : serverStatus === 'online'
      ? 'Server Ready · Sign In'
      : 'Local Eval Mode';
  return (
    <div className="flex min-w-0 items-center gap-2 pl-1">
      <FlaskConical className="h-4 w-4 shrink-0 text-[var(--warn-text)]" aria-hidden="true" />
      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">LLM Prompt Manager</span>
      <span className="hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-muted)] xl:inline-flex">
        {badge}
      </span>
    </div>
  );
}

function hasDraggedFiles(event) {
  const types = Array.from(event.dataTransfer?.types || []);
  return types.includes('Files');
}

function WorkspaceShell() {
  const {
    state,
    dispatch,
    loadFolderFiles,
    openWritableFolder,
    canUseDirectoryPicker,
    loadDroppedItems,
    cancelLoading,
    loadSampleRepo,
    promptBundle,
    mcpFindings,
    flaggedCheckedFiles,
    isExactMode,
    totalFlaggedInRepo,
  } = useWorkspace();
  const { theme, toggleTheme } = useTheme();
  const analysis = useRepositoryAnalysis(state.repoName, state.files, state.ignorePatterns);
  const isReady = analysis.status === 'ready';
  const trace = useTraceAnalysis(isReady ? analysis.result : null, state.files);
  const { pin } = state;
  const follow = useFollowState({ pin, isReady, trace, dispatch });
  const [isDragging, setIsDragging] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showHome, setShowHome] = useState(false);
  const [handoffOnly, setHandoffOnly] = useState(false);
  const [activeSuite, setActiveSuite] = useState('hub');
  const [promptSubView, setPromptSubView] = useState('eval');
  const [promptStats, setPromptStats] = useState(null); // null until they are loaded
  const [dbLiveActive, setDbLiveActive] = useState(false);
  const [mongoOpen, setMongoOpen] = useState(false);
  const [suiteShellOpen, setSuiteShellOpen] = useState(false);
  const [welcomeStep, setWelcomeStep] = useState('home');
  const [suiteSession, setSuiteSession] = useState(0);
  const [dbSchema, setDbSchema] = useState(null);
  const [hasEdits, setHasEdits] = useState(false);
  const [drop, setDrop] = useState(null);
  const [envKeys, setEnvKeys] = useState([]);
  const [promptCheck, setPromptCheck] = useState(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [suiteFocus, setSuiteFocus] = useState(null);
  if (suiteFocus?.fromLive && !dbLiveActive) setSuiteFocus(null);
  const [focusPin, setFocusPin] = useState(pin);
  // A new pin takes over from the column or key a suite was opened for.
  if (focusPin !== pin) {
    setFocusPin(pin);
    setSuiteFocus(null);
  }
  const previousFilesRef = useRef(state.files);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef(null);
  const navButtonRef = useRef(null);
  const mainRef = useRef(null);
  const teamEnvActionsRef = useRef(null);

  const registerTeamEnvActions = useCallback((actions) => {
    teamEnvActionsRef.current = actions;
  }, []);

  useEffect(() => {
    if (previousFilesRef.current !== state.files) {
      previousFilesRef.current = state.files;
      // oxlint-disable-next-line react/set-state-in-effect
      setSuiteFocus(null);
      // A folder opened in a Frontend module is wanted there: the module goes on with its pages.
      if (state.repoName && suiteShellOpen && FRONTEND_IDS.includes(activeSuite)) return;
      // oxlint-disable-next-line react/set-state-in-effect
      setShowHome(false);
      setHandoffOnly(false);
      setActiveSuite('hub');
      setSuiteShellOpen(false);
      setWelcomeStep('home');
      if (!state.repoName) {
        // Clearing the project also clears what was imported from it into the suites.
        setSuiteSession((n) => n + 1);
        setDbSchema(null);
        setMongoOpen(false);
        setHasEdits(false);
        setEnvKeys([]);
        setPromptCheck(null);
      }
    }
  }, [state.files, state.repoName, suiteShellOpen, activeSuite]);

  const forgetImpactTarget = useCallback(() => dispatch({ type: 'CLEAR_IMPACT_TARGET' }), [dispatch]);

  const goHome = useCallback(() => {
    forgetImpactTarget();
    setMobileNavOpen(false);
    setSuiteShellOpen(false);
    setActiveSuite('hub');
    setWelcomeStep('home');
    setShowHome(true);
  }, [forgetImpactTarget]);

  const openProjectPage = useCallback(() => {
    forgetImpactTarget();
    setMobileNavOpen(false);
    setSuiteShellOpen(false);
    setActiveSuite('hub');
    setWelcomeStep('upload');
    setShowHome(true);
  }, [forgetImpactTarget]);

  const openSuite = useCallback((suiteId, focus = null) => {
    setMobileNavOpen(false);
    if (suiteId === 'schema' && focus?.kind === 'column') setMongoOpen(false);
    setSuiteFocus(focus);
    setHandoffOnly(false);
    if (suiteId === 'hub') {
      setActiveSuite('hub');
      setSuiteShellOpen(false);
      if (state.repoName) {
        setShowHome(false);
      } else {
        setWelcomeStep('upload');
        setShowHome(true);
      }
      return;
    }

    forgetImpactTarget();
    setActiveSuite(suiteId);
    setShowHome(false);
    setSuiteShellOpen(true);
  }, [state.repoName, forgetImpactTarget]);

  // A page that the bookmark sends from the user's own app. It opens in the Frontend module that is in use, or else in UI Check.
  const [sentPage, setSentPage] = useState(null);
  const relay = usePageRelay({
    canTake: Boolean(state.repoName) && !state.isSampleRepo,
    onSent: (page) => { setSentPage({ page }); if (!suiteShellOpen || !PAGE_IDS.includes(activeSuite)) openSuite('ui-check'); },
  });

  const showImpact = useCallback((target) => {
    dispatch({ type: 'SHOW_IMPACT', target });
    openSuite('hub');
  }, [dispatch, openSuite]);

  const openTab = useCallback((tab) => {
    dispatch({ type: 'SET_ACTIVE_TAB', tab });
    openSuite('hub');
  }, [dispatch, openSuite]);

  const openFile = useCallback((path, lens = '') => {
    dispatch({ type: 'SET_DNA_FOCUS', path, lens });
    openSuite('hub');
  }, [dispatch, openSuite]);

  /** Follows a link from Needs Attention. */
  const go = useCallback((link) => {
    if (link.type === 'file') openFile(link.path);
    else if (link.type === 'footprint') openFile(link.path, 'footprint');
    else if (link.type === 'impact') showImpact(link.target);
    else if (link.type === 'scope') openTab('handoff');
    else if (link.type === 'env') openSuite('env', { key: link.key || '' });
    else openSuite('prompts');
  }, [openFile, openSuite, openTab, showImpact]);

  const openRelated = useCallback((item) => {
    const target = makePin(item);
    if (target.kind === 'column') openSuite('schema', target);
    else if (target.kind === 'env') openSuite('env', target);
    else showImpact(target);
  }, [openSuite, showImpact]);

  // The attention list and search both need the project's columns, keys and prompts.
  const needsTargets = Boolean(state.repoName) && isReady && (state.activeTab === 'overview' || paletteOpen);
  const { open: readTargets, scan } = trace;
  useEffect(() => { if (needsTargets) readTargets(); }, [needsTargets, readTargets]);
  const targets = scan?.targets || null;

  const { result: scopeResult } = useScopeResult(isReady ? analysis.result : null, !isReady);
  const attention = useMemo(
    () => (state.repoName ? buildAttention({ files: state.files, repoName: state.repoName, targets, prompt: promptCheck, scope: scopeResult }) : null),
    [state.files, state.repoName, targets, promptCheck, scopeResult],
  );

  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setPaletteOpen((isOpen) => !isOpen);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchables = useMemo(() => {
    if (!paletteOpen) return [];
    const action = (id, label, run, detail = '') => ({ id: `action:${id}`, kind: 'action', label, detail, run });
    const items = [
      ...(state.repoName ? HUB_TABS.map((tab) => action(tab.id, tab.label, () => openTab(tab.id), 'Repository Hub')) : []),
      ...SUITES.filter((suite) => suite.id !== 'hub' || !state.repoName).map((suite) => action(suite.id, suite.title, () => openSuite(suite.id))),
      action('open', state.repoName ? 'Open another project' : 'Open a project', openProjectPage),
      ...(state.repoName ? [] : [action('demo', 'Try the demo project', loadSampleRepo)]),
      ...(pin ? [action('unpin', `Stop following ${pin.name}`, () => dispatch({ type: 'SET_PIN', pin: null }))] : []),
      action('theme', theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme', toggleTheme),
      action('home', 'Go to the home page', goHome),
    ];
    const known = new Set();
    const add = (id, target, detail, run) => { if (!known.has(id)) { known.add(id); items.push({ id, kind: target.kind, label: target.name, detail, target, run }); } };
    for (const path of Object.keys(state.files)) items.push({ id: `file:${path}`, kind: 'file', label: path, run: () => openFile(path) });
    for (const target of targets || []) add(target.id, { ...target, name: target.label }, target.detail || (target.uses ? `used in ${target.uses} file${target.uses === 1 ? '' : 's'}` : ''), () => showImpact({ id: target.id, kind: target.kind, name: target.label }));
    // Loaded in another suite, but not part of the open project.
    for (const table of dbSchema?.schema.tables || []) for (const column of table.columns) {
      const target = columnTarget(table, column);
      add(`column:${table.schema === 'public' ? '' : `${table.schema}.`}${target.name}`, target, 'in DB Schema', () => openSuite('schema', target));
    }
    for (const key of envKeys) add(`env:${key}`, envTarget(key), 'in Team .env', () => openSuite('env', envTarget(key)));
    return items;
  }, [paletteOpen, state.repoName, state.files, pin, theme, targets, dbSchema, envKeys, openTab, openSuite, openProjectPage, loadSampleRepo, toggleTheme, goHome, openFile, showImpact, dispatch]);

  const openFolderPicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  function handleFolderChange(event) {
    const files = event.target.files;
    if (files && files.length > 0) loadFolderFiles(files);
    event.target.value = '';
  }

  const closeMobileNav = useCallback(() => {
    setMobileNavOpen(false);
    if (window.innerWidth < 1024) navButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e) => { if (e.matches) setMobileNavOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    el.inert = mobileNavOpen && Boolean(state.repoName);
  }, [mobileNavOpen, state.repoName]);

  const resetDrag = useCallback(() => {
    dragDepthRef.current = 0;
    setIsDragging(false);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => { if (document.hidden) resetDrag(); };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        resetDrag();
        if (mobileNavOpen) closeMobileNav();
      }
    };
    const handleWindowDragLeave = (event) => {
      if (!event.relatedTarget || event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) {
        resetDrag();
      }
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    window.addEventListener('blur', resetDrag);
    window.addEventListener('dragleave', handleWindowDragLeave);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
      window.removeEventListener('blur', resetDrag);
      window.removeEventListener('dragleave', handleWindowDragLeave);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [resetDrag, mobileNavOpen, closeMobileNav]);

  const inSuiteShell = suiteShellOpen && activeSuite !== 'hub';
  const inHubWorkspace = Boolean(state.repoName) && !showHome && !inSuiteShell;

  const page = inSuiteShell ? activeSuite : inHubWorkspace ? 'hub' : handoffOnly && !state.repoName ? 'handoff' : welcomeStep;
  const opensPages = inSuiteShell && PAGE_IDS.includes(activeSuite);
  const takesDrops = page === 'hub' || page === 'upload' || opensPages;
  // These modules show in their own window how far a folder is.
  const showsLoading = inSuiteShell && FRONTEND_IDS.includes(activeSuite);

  function handleDragEnter(event) {
    if (!hasDraggedFiles(event)) { if (dragDepthRef.current > 0) resetDrag(); return; }
    event.preventDefault();
    if (!takesDrops) return;
    dragDepthRef.current += 1;
    setIsDragging(true);
  }
  function handleDragOver(event) {
    if (!hasDraggedFiles(event)) { if (dragDepthRef.current > 0) resetDrag(); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = takesDrops ? 'copy' : 'none';
  }
  function handleDragLeave(event) {
    if (!hasDraggedFiles(event)) { if (dragDepthRef.current > 0) resetDrag(); return; }
    event.preventDefault();
    if (!event.relatedTarget) { resetDrag(); return; }
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  }
  function handleDrop(event) {
    if (!hasDraggedFiles(event)) { resetDrag(); return; }
    event.preventDefault();
    resetDrag();
    if (!takesDrops) return;
    // The browser asks before a chosen folder is read, but not before a dropped one, so RepoKit does.
    const found = readDrop(event.dataTransfer);
    setDrop(found);
    if (!found) dispatch({ type: 'SET_LOAD_ERROR', error: 'Your browser could not read what you dropped. Drop a folder that is saved on your computer, or choose it instead.' });
  }

  /** Longer text, code and uploads are work worth a warning before leaving. Search boxes are not. */
  function noteEdit(event) {
    if (!hasEdits && event.target.closest?.('textarea, [contenteditable="true"], input[type="file"]:not([webkitdirectory])')) setHasEdits(true);
  }

  function renderNavBadge(id) {
    if (id === 'overview' && attention?.total > 0) {
      return <span className={`rk-nav-badge ${attention.urgent ? 'is-err' : 'is-warn'}`}>{attention.total}</span>;
    }
    if (id === 'packer') {
      if (flaggedCheckedFiles.length > 0) {
        return <span className="rk-nav-badge is-err">{flaggedCheckedFiles.length}!</span>;
      }
      if (state.checkedPaths.length > 0) {
        return <span className="rk-nav-badge">{state.checkedPaths.length}</span>;
      }
    }
    if (id === 'mcp') {
      if (mcpFindings.length > 0) {
        const high = mcpFindings.some((f) => f.severity === 'high');
        return <span className={`rk-nav-badge ${high ? 'is-err' : 'is-warn'}`}>{mcpFindings.length}</span>;
      }
      if (state.mcp.servers.length > 0) {
        return <span className="rk-nav-badge">{state.mcp.servers.length}</span>;
      }
    }
    if (id === 'agents' && state.detectedMeta.existingAgentsMd) {
      return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok-text)]" title="Existing AGENTS.md detected" />;
    }
    return null;
  }

  const eligibleCount = Object.keys(state.files).length;

  usePlace({ page, tab: state.activeTab }, (place) => {
    if (place.page === 'hub') dispatch({ type: 'SET_ACTIVE_TAB', tab: place.tab });
    if (SUITE_IDS.includes(place.page)) { openSuite(place.page); return; }
    setHandoffOnly(false);
    if (place.page === 'handoff' && !state.repoName) { setSuiteShellOpen(false); setHandoffOnly(true); return; }
    goHome();
    if (place.page !== 'handoff') setWelcomeStep(place.page);
  });
  useLeaveWarning(hasEdits || (Boolean(state.repoName) && !state.isSampleRepo));

  const pinBar = (
    <PinBar
      hasProject={Boolean(state.repoName)}
      onOpenProject={openProjectPage}
      onShowImpact={showImpact}
      onOpenFile={openFile}
      onOpenRelated={openRelated}
    />
  );

  return (
    <AnalysisContext.Provider value={analysis}>
      <TraceContext.Provider value={trace}>
      <FollowContext.Provider value={follow}>
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onInput={noteEdit}
        onChange={noteEdit}
        className={`flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)] ${inHubWorkspace || inSuiteShell ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          // eslint-disable-next-line react/no-unknown-property
          webkitdirectory=""
          onChange={handleFolderChange}
          className="hidden"
          aria-label="Select local repository folder"
        />

        <DropOverlay active={isDragging && (inHubWorkspace || opensPages)} forPages={opensPages} />
        <OpenFolderDialog
          drop={drop}
          openName={state.repoName}
          error={state.loadError}
          onOpen={() => { setDrop(null); loadDroppedItems(drop); }}
          onBrowse={() => { dispatch({ type: 'SET_LOAD_ERROR', error: null }); openFolderPicker(); }}
          onClose={() => { setDrop(null); dispatch({ type: 'SET_LOAD_ERROR', error: null }); }}
        />
        {paletteOpen && (
          <CommandPalette
            items={searchables}
            note={needsTargets && !targets && !scan?.error ? 'Still reading columns, keys and prompts…' : ''}
            onChoose={(item) => item.run()}
            onFollow={(target) => dispatch({ type: 'SET_PIN', pin: makePin(target) })}
            onClose={() => setPaletteOpen(false)}
          />
        )}
        <ProjectLoadingStatus
          active={state.isLoadingRepo && !(showsLoading && state.loadingMode === 'workspace')}
          mode={state.loadingMode}
          detail={state.loadingDetail}
          progress={state.loadingProgress}
          onCancel={cancelLoading}
          theme={theme}
        />

        {handoffOnly && !state.repoName && !inSuiteShell && (
          <div className="rk-handoff-standalone">
            <button type="button" className="rk-dna-button" onClick={() => setHandoffOnly(false)}>Back to home</button>
            <Suspense fallback={<p role="status">Loading handoff studio…</p>}><HandoffStudio /></Suspense>
          </div>
        )}

        {(!state.repoName || showHome) && !handoffOnly && !inSuiteShell && (
          <WelcomeView
            onOpenFolder={openFolderPicker}
            onReturnToWorkspace={state.repoName ? () => { setShowHome(false); setActiveSuite('hub'); setSuiteShellOpen(false); } : undefined}
            step={welcomeStep}
            isDragging={isDragging}
            onGetStarted={() => setWelcomeStep('suites')}
            onOpenSide={setWelcomeStep}
            onOpenSuite={(id) => openSuite(id)}
            onGoHome={() => { resetDrag(); forgetImpactTarget(); setWelcomeStep('home'); }}
            onOpenHandoff={() => {
              forgetImpactTarget();
              if (state.repoName) { setShowHome(false); setActiveSuite('hub'); setSuiteShellOpen(false); dispatch({ type: 'SET_ACTIVE_TAB', tab: 'handoff' }); }
              else setHandoffOnly(true);
            }}
            onBack={() => {
              resetDrag();
              forgetImpactTarget();
              setWelcomeStep((prev) => (prev === 'upload' ? 'backend' : 'suites'));
            }}
            replayIntro={showHome && welcomeStep === 'home'}
            theme={theme}
            hasLoadedRepo={Boolean(state.repoName)}
          />
        )}

        <SuiteLink.Provider value={openSuite}>
        <div key={suiteSession} className={inSuiteShell ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          {inSuiteShell && (
            <Header
              onGoHome={goHome}
              onOpenProject={openProjectPage}
              onToggleNav={() => {}}
              navOpen={false}
              navButtonRef={navButtonRef}
              theme={theme}
              onToggleTheme={toggleTheme}
              activeSuite={activeSuite}
              onSelectSuite={(id) => openSuite(id)}
              onOpenSearch={() => setPaletteOpen(true)}
              showNavToggle={false}
              headerExtras={activeSuite === 'prompts' ? (
                <div className="flex min-w-0 items-center gap-2">
                  <PromptHeaderMeta stats={promptStats} />
                  <button
                    type="button"
                    aria-pressed={promptSubView === 'enhance'}
                    onClick={() => setPromptSubView((prev) => (prev === 'enhance' ? 'eval' : 'enhance'))}
                    className={`rk-transition inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
                      promptSubView === 'enhance'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>Enhance My Prompt</span>
                  </button>
                  <PromptKeysPopover />
                </div>
              ) : activeSuite === 'schema' ? (
                suiteFocus?.kind === 'growth' ? <span className="text-xs text-[var(--text-muted)]">Growth Lab snapshot</span> : <SchemaHeaderMeta liveActive={dbLiveActive} mongo={mongoOpen} />
              ) : activeSuite === 'env' ? (
                <TeamEnvHeaderMeta />
              ) : LOCAL_SUITES[activeSuite] || FRONTEND_IDS.includes(activeSuite) ? (
                <LocalHeaderMeta suite={getSuiteById(activeSuite)} />
              ) : null}
              headerRightExtras={activeSuite === 'env' ? (
                <div className="hidden shrink-0 items-center gap-1.5 md:flex">
                  <button
                    type="button"
                    onClick={() => teamEnvActionsRef.current?.openUpload?.()}
                    className="rk-dna-button inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Load .env files
                  </button>
                  <button
                    type="button"
                    onClick={() => teamEnvActionsRef.current?.loadDemo?.()}
                    className="rk-dna-button inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Demo Envs
                  </button>
                  <button
                    type="button"
                    onClick={() => teamEnvActionsRef.current?.exportExample?.()}
                    className="rk-cta rk-ws-btn inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export .env.example
                  </button>
                </div>
              ) : null}
            />
          )}
          {inSuiteShell && !FRONTEND_IDS.includes(activeSuite) && pinBar}
          {inSuiteShell && relay.step !== 'idle' && (
            <div className="rk-relay" role="status">
              <p>{relay.step === 'waiting' ? 'Copying the page from your app…' : 'The page opened in your other RepoKit tab, where your project is open.'}</p>
              {relay.step === 'passed' && <button type="button" className="rk-dna-button" onClick={relay.take}>Use it here instead</button>}
            </div>
          )}
          <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <SuitePanel name="LLM Prompt Manager" active={inSuiteShell && activeSuite === 'prompts'}>
              <PromptEvalSuite
                active={inSuiteShell && activeSuite === 'prompts'}
                subView={promptSubView}
                onChangeSubView={setPromptSubView}
                onStatsChange={setPromptStats}
                onShowImpact={showImpact}
                onCheckResult={setPromptCheck}
                dbSchema={dbSchema}
                repoFiles={state.repoName ? state.files : null}
                repoName={state.repoName || ''}
              />
            </SuitePanel>
            <SuitePanel name="Team .env" active={inSuiteShell && activeSuite === 'env'}>
              <TeamEnvSuite
                active={inSuiteShell && activeSuite === 'env'}
                repoFiles={state.repoName ? state.files : null}
                focus={activeSuite === 'env' ? suiteFocus : null}
                onKeysChange={setEnvKeys}
                onRegisterActions={registerTeamEnvActions}
                onShowImpact={showImpact}
              />
            </SuitePanel>
            <SuitePanel name="Visual Database Schema" active={inSuiteShell && activeSuite === 'schema'}>
              <DbSchemaSuite
                mongoOpen={mongoOpen}
                onMongoOpen={setMongoOpen}
                active={inSuiteShell && activeSuite === 'schema'}
                focus={activeSuite === 'schema' ? suiteFocus : null}
                onSchemaChange={setDbSchema}
                repoFiles={state.repoName ? state.files : null}
                onLiveStateChange={setDbLiveActive}
                onShowImpact={showImpact}
              />
            </SuitePanel>
            <SuitePanel name="This module" active={inSuiteShell && FRONTEND_IDS.includes(activeSuite)}>
              <FrontendSuites
                focus={suiteFocus}
                activeSuite={activeSuite}
                isShown={inSuiteShell}
                repoFiles={state.repoName ? state.files : null}
                repoName={state.repoName || ''}
                ignorePatterns={state.ignorePatterns}
                disk={state.disk}
                sent={sentPage}
                onOpenProject={openProjectPage}
                onOpenFolder={canUseDirectoryPicker ? openWritableFolder : openFolderPicker}
                loading={state.isLoadingRepo && state.loadingMode === 'workspace' ? { detail: state.loadingDetail, progress: state.loadingProgress } : null}
                onOpenFiles={loadFolderFiles}
                onCancelLoading={cancelLoading}
                onOpenFile={openFile}
              />
            </SuitePanel>
            {Object.entries(LOCAL_SUITES).map(([id, Suite]) => (
              <SuitePanel key={id} name={getSuiteById(id).title} active={inSuiteShell && activeSuite === id}>
                <Suite
                  focus={activeSuite === id ? suiteFocus : null}
                  active={inSuiteShell && activeSuite === id}
                  repoFiles={state.repoName ? state.files : null}
                  repoName={state.repoName || ''}
                  onOpenProject={openProjectPage}
                  onOpenFile={openFile}
                />
              </SuitePanel>
            ))}
          </main>
        </div>
        </SuiteLink.Provider>

        {state.repoName && (
          <div className={showHome || inSuiteShell ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
            <Header
              onGoHome={goHome}
              onOpenProject={openProjectPage}
              onToggleNav={() => setMobileNavOpen((prev) => !prev)}
              navOpen={mobileNavOpen}
              navButtonRef={navButtonRef}
              theme={theme}
              onToggleTheme={toggleTheme}
              activeSuite={activeSuite}
              onSelectSuite={(id) => openSuite(id)}
              onOpenSearch={() => setPaletteOpen(true)}
            />
            {inHubWorkspace && pinBar}

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              {mobileNavOpen && (
                <div
                  aria-hidden="true"
                  onClick={closeMobileNav}
                  className="fixed inset-0 z-30 bg-[var(--scrim)] backdrop-blur-[2px] lg:hidden"
                />
              )}

              <ModuleNavSidebar
                activeTab={state.activeTab}
                onSelect={(tab) => dispatch({ type: 'SET_ACTIVE_TAB', tab })}
                collapsed={navCollapsed}
                onToggleCollapse={() => setNavCollapsed((c) => !c)}
                mobileOpen={mobileNavOpen}
                onCloseMobile={closeMobileNav}
                renderBadge={renderNavBadge}
              />

              <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-hidden">
                <TabPanel id="overview" activeTab={state.activeTab}>
                  <AttentionTab attention={attention} repoName={state.repoName} isSample={state.isSampleRepo} onGo={go} />
                </TabPanel>
                <TabPanel id="dna" activeTab={state.activeTab}>
                  <LazyPanel active={state.activeTab === 'dna'} fallback="Loading Repository DNA…">
                    <RepositoryDNA />
                  </LazyPanel>
                </TabPanel>
                <TabPanel id="impact" activeTab={state.activeTab}>
                  <LazyPanel active={state.activeTab === 'impact'} fallback="Loading Change Impact…">
                    <ChangeImpactAnalyzer />
                  </LazyPanel>
                </TabPanel>
                <TabPanel id="audit" activeTab={state.activeTab}>
                  <LazyPanel active={state.activeTab === 'audit'} fallback="Loading AI Readiness…">
                    <ReadinessAuditor />
                  </LazyPanel>
                </TabPanel>
                <TabPanel id="packer" activeTab={state.activeTab}>
                  <PackerTab />
                </TabPanel>
                <TabPanel id="smart" activeTab={state.activeTab}>
                  <LazyPanel active={state.activeTab === 'smart'} fallback="Loading Smart Context…">
                    <SmartContext />
                  </LazyPanel>
                </TabPanel>
                <TabPanel id="agents" activeTab={state.activeTab}>
                  <AgentsMdTab />
                </TabPanel>
                <TabPanel id="mcp" activeTab={state.activeTab}>
                  <McpTab />
                </TabPanel>
                <TabPanel id="handoff" activeTab={state.activeTab}>
                  <LazyPanel active={state.activeTab === 'handoff'} fallback="Loading Agent Handoff…">
                    <HandoffStudio />
                  </LazyPanel>
                </TabPanel>
              </main>
            </div>

            <StatusBar
              repoName={state.repoName}
              eligibleCount={eligibleCount}
              analysis={analysis}
              activeTab={state.activeTab}
              selectedCount={promptBundle.includedCount}
              tokenCount={promptBundle.totalTokens}
              isExactMode={isExactMode}
              flaggedCount={totalFlaggedInRepo}
              onShowFlagged={() => dispatch({ type: 'SET_ACTIVE_TAB', tab: 'overview' })}
            />
          </div>
        )}
      </div>
      </FollowContext.Provider>
      </TraceContext.Provider>
    </AnalysisContext.Provider>
  );
}

export default function App() {
  return (
    <SaasProvider>
      <WorkspaceProvider>
        <WorkspaceShell />
      </WorkspaceProvider>
    </SaasProvider>
  );
}
