import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PageContext } from '../../context/PageContext.js';
import { useWorkspace } from '../../context/useWorkspace.js';
import { readDelivery } from '../../core/page/delivery.js';
import { usePageState } from '../../hooks/usePageState.js';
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

/** All modules of the Frontend side. They look at the same page, so a page opened in one is open in all. */
export default function FrontendSuites({ activeSuite, isShown, repoFiles, repoName, sent, onOpenProject, onOpenFile }) {
  const { saveChangedFiles } = useWorkspace();
  const [visited, setVisited] = useState([]), [isPicking, setIsPicking] = useState(false), [error, setError] = useState(''), taken = useRef(null);
  const state = usePageState({ projectFiles: repoFiles, projectName: repoName, onSave: saveChangedFiles }), { openPage } = state;
  if (isShown && MODULES[activeSuite] && !visited.includes(activeSuite)) setVisited([...visited, activeSuite]);

  useEffect(() => {
    if (!sent || taken.current === sent) return;
    taken.current = sent;
    // The message comes from outside of React, once per click on the bookmark.
    // oxlint-disable-next-line react/set-state-in-effect
    try { openPage(readDelivery(sent.page)); setError(''); setIsPicking(false); } catch (failed) { setError(failed.message); }
  }, [sent, openPage]);

  const value = useMemo(() => ({ ...state, onOpenProject, onOpenFile: state.isExample ? null : onOpenFile, pickPage: () => setIsPicking(true) }), [state, onOpenProject, onOpenFile]);
  return (
    <PageContext.Provider value={value}>
      {error && <div className="rk-fe-notice" role="alert"><p>{error}</p><button type="button" className="rk-dna-button" onClick={() => setError('')}>Close</button></div>}
      {visited.map((id) => {
        const Module = MODULES[id], active = isShown && id === activeSuite;
        return <div key={id} hidden={!active} className="rk-fe-room"><Suspense fallback={<p role="status" className="p-4 text-xs text-[var(--text-muted)]">Loading module…</p>}><Module active={active} /></Suspense></div>;
      })}
      {isPicking && <PagePicker onClose={() => setIsPicking(false)} />}
    </PageContext.Provider>
  );
}
