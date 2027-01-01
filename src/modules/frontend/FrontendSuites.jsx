import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import ErrorBoundary from '../../components/ErrorBoundary.jsx';
import { PageContext } from '../../context/PageContext.js';
import { SuiteLink, useOpenSuite } from '../../context/SuiteLink.js';
import { useWorkspace } from '../../context/useWorkspace.js';
import { readDelivery } from '../../core/page/delivery.js';
import { getSuiteById } from '../../core/suites.js';
import { usePageState } from '../../hooks/usePageState.js';
import { useProjectPages } from '../../hooks/useProjectPages.js';
import LivePage from './LivePage.jsx';
import PagePicker from './PagePicker.jsx';
import './frontend.css';

const MODULES = {
  'ui-check': lazy(() => import('../ui-check/UiCheckSuite.jsx')),
  'page-builder': lazy(() => import('../page-builder/PageBuilderSuite.jsx')),
  'layout-debugger': lazy(() => import('../layout-debugger/LayoutDebuggerSuite.jsx')),
  'overflow-scanner': lazy(() => import('../overflow-scanner/OverflowScannerSuite.jsx')),
  'network-chaos': lazy(() => import('../network-chaos/NetworkChaosSuite.jsx')),
  'bug-reporter': lazy(() => import('../bug-reporter/BugReporterSuite.jsx')),
  'asset-workbench': lazy(() => import('../asset-workbench/AssetWorkbenchSuite.jsx')),
};

/** Check the generated HTML in isolation. Edits to the source page and builder history stay intact. */
function PageReview({ suite, page, target }) {
  const openSuite = useOpenSuite();
  const preview = usePageState({ initialPage: page, projectFiles: null, projectName: page.title });
  const Check = MODULES[suite], workbench = page.source === 'workbench';
  // Keep the same isolated edit history through Scanner → Debugger → Scanner.
  const follow = (id, next) => openSuite(id, { kind: 'workbench', page, target: next });
  const back = () => openSuite(workbench ? 'asset-workbench' : 'page-builder');
  return (
    <SuiteLink.Provider value={workbench ? follow : openSuite}>
      <PageContext.Provider value={{ ...preview, pickPage: back, reviewSuite: suite }}>
        <Check active focus={target} />
      </PageContext.Provider>
    </SuiteLink.Provider>
  );
}

/** All modules of the Frontend side. They look at the same page, so a page opened in one is open in all. */
export default function FrontendSuites({ activeSuite, focus, isShown, repoFiles, repoName, ignorePatterns, disk, sent, loading, onOpenProject, onOpenFolder, onOpenFiles, onCancelLoading, onOpenFile }) {
  const { saveChangedFiles } = useWorkspace();
  const [visited, setVisited] = useState([]), [isPicking, setIsPicking] = useState(false), [error, setError] = useState(''), taken = useRef(null);
  const state = usePageState({ projectFiles: repoFiles, projectName: repoName, onSave: saveChangedFiles }), { openPage } = state;
  const pages = useProjectPages({ disk, files: state.projectFiles, ignorePatterns, onPage: openPage }), [live, setLive] = useState(null), [known, setKnown] = useState(disk);
  // A folder that is opened here shows how far it is, and is asked for its pages at once.
  if (loading && !isPicking && isShown && MODULES[activeSuite]) setIsPicking('new');
  if (known !== disk) { setKnown(disk); setLive(null); if (isShown && disk && MODULES[activeSuite]) setIsPicking('new'); }
  if (isShown && MODULES[activeSuite] && !visited.includes(activeSuite)) setVisited([...visited, activeSuite]);

  useEffect(() => {
    if (!sent || taken.current === sent) return;
    taken.current = sent;
    // The message comes from outside of React, once per click on the bookmark.
    // oxlint-disable-next-line react/set-state-in-effect
    try { openPage(readDelivery(sent.page)); setError(''); setIsPicking(false); } catch (failed) { setError(failed.message); }
  }, [sent, openPage]);

  const value = useMemo(() => ({ ...state, ...pages, onOpenProject, onOpenFolder, onOpenFiles, loading, onCancelLoading, onOpenFile: state.isExample ? null : onOpenFile, pickPage: () => setIsPicking(true), showLive: (at) => { setIsPicking(false); setLive(at); } }), [state, pages, onOpenProject, onOpenFolder, onOpenFiles, loading, onCancelLoading, onOpenFile]);
  const reviewing = isShown && ((activeSuite === 'ui-check' && focus?.kind === 'builder')
    || (focus?.kind === 'workbench' && ['ui-check', 'layout-debugger', 'overflow-scanner'].includes(activeSuite)));
  return (
    <PageContext.Provider value={value}>
      {reviewing && <div className="rk-fe-room">
        <ErrorBoundary name={focus.page.title} resetKey={focus.page.key}>
          <Suspense fallback={<p role="status">Opening preview…</p>}>
            <PageReview key={focus.page.key} suite={activeSuite} page={focus.page} target={focus.target} />
          </Suspense>
        </ErrorBoundary>
      </div>}
      {error && <div className="rk-fe-notice" role="alert"><p>{error}</p><button type="button" className="rk-dna-button" onClick={() => setError('')}>Close</button></div>}
      {visited.map((id) => {
        const Module = MODULES[id], active = isShown && id === activeSuite && !reviewing;
        return (
          <div key={id} hidden={!active} className="rk-fe-room">
            <ErrorBoundary name={getSuiteById(id).title} resetKey={`${active} ${state.page.key}`} more={<button type="button" className="rk-dna-button" onClick={() => setIsPicking(true)}>Open another page</button>}>
              <Suspense fallback={<p role="status" className="p-4 text-xs text-[var(--text-muted)]">Loading module…</p>}><Module active={active} focus={active ? focus : null} /></Suspense>
            </ErrorBoundary>
          </div>
        );
      })}
      {isPicking && <PagePicker isNew={isPicking === 'new'} onClose={() => setIsPicking(false)} />}
      {live && <LivePage key={`${live.path} ${live.address || ''}`} at={live} onClose={() => setLive(null)} />}
    </PageContext.Provider>
  );
}
