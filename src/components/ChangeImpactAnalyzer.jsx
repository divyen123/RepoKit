import { useEffect, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useSharedTrace } from '../context/FollowContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { TRACE_KINDS } from '../core/impact/kinds.js';
import { useImpactAnalysis } from '../hooks/useImpactAnalysis.js';
import ImpactDataSelector from './ImpactDataSelector.jsx';
import ImpactResults from './ImpactResults.jsx';
import ImpactTargetSelector from './ImpactTargetSelector.jsx';
import CoverageExplorer from './CoverageExplorer.jsx';
import ApiContracts from './ApiContracts.jsx';
import { ModuleHeader } from './WorkspaceUI.jsx';

const initialOptions = () => ({
  targets: [],
  symbol: '',
  scenario: 'internal',
  depth: 3,
  limit: 300,
  includeTests: true,
  critical: [],
});

const KINDS = [{ id: 'file', label: 'Files' }, ...TRACE_KINDS];

function missingText({ kind, name }, repoName) {
  if (kind === 'env') return `Nothing in ${repoName} sets or reads ${name}.`;
  if (kind === 'column') return `${name} isn't defined in ${repoName}. RepoKit reads .sql files, Drizzle tables and Prisma models.`;
  return `The text of “${name}” isn't in ${repoName}. RepoKit looks for its sentences of four words or more, so check that the wording matches your code.`;
}

export default function ChangeImpactAnalyzer() {
  const { state, dispatch } = useWorkspace();
  const analysis = useSharedAnalysis();
  const impact = useImpactAnalysis(analysis?.status === 'ready' ? analysis.result : null, state.files);
  const [options, setOptions] = useState(initialOptions);
  const { scan, impact: last, open, trace } = useSharedTrace();
  const [kind, setKind] = useState('file');
  const [picked, setPicked] = useState(null);
  const found = last?.result?.kind === kind && picked ? last.result : null;

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    setOptions(initialOptions());
    setPicked(null);
  }, [state.files]);

  useEffect(() => {
    if (!state.impactTarget) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setKind(state.impactTarget.kind);
    setPicked({ target: state.impactTarget, critical: [] });
    dispatch({ type: 'CLEAR_IMPACT_TARGET' });
  }, [state.impactTarget, dispatch]);

  useEffect(() => {
    if (kind !== 'file') open();
  }, [kind, open]);

  useEffect(() => {
    if (picked) trace('impact', picked.target, { critical: picked.critical });
  }, [picked, trace]);

  function run(next = options) {
    if (analysis?.status !== 'ready') return;
    const paths = new Set(analysis.result.files.map((f) => f.path));
    const clean = {
      ...next,
      targets: next.targets.filter((p) => paths.has(p)),
      critical: next.critical.filter((p) => paths.has(p)),
    };
    if (!clean.targets.length) return;
    setOptions(clean);
    impact.run(clean);
  }

  function handleSelectSingle(path) {
    const next = { ...options, targets: [path], symbol: '' };
    run(next);
  }

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="Change Impact"
        description="Pick a file, database column, env key, or prompt to see every file and screen that depends on it."
        actions={(
          <>
          <ApiContracts ready={analysis?.status === 'ready'} onTrace={(path) => { setKind('file'); setPicked(null); handleSelectSingle(path); }} />
          <CoverageExplorer repository={state.files} paths={analysis?.status === 'ready' ? analysis.result.files : null}
            onTrace={(path) => { setKind('file'); setPicked(null); handleSelectSingle(path); }} />
          <div className="rk-dna-segment" role="group" aria-label="What to trace">
            {KINDS.map((item) => {
              const count = scan?.targets?.filter((t) => t.kind === item.id).length;
              return (
                <button key={item.id} type="button" aria-pressed={kind === item.id} onClick={() => { setKind(item.id); setPicked(null); }}>
                  {item.label}{count ? ` ${count}` : ''}
                </button>
              );
            })}
          </div>
          </>
        )}
      />
      <div className="rk-module-body rk-scroll rk-impact">
        {analysis?.status === 'ready' && kind !== 'file' ? (
          <ImpactDataSelector
            key={kind}
            kind={kind}
            scan={scan}
            selectedId={picked?.target.id || found?.targetId}
            onSelect={(target) => setPicked({ target: { id: target.id, kind }, critical: [] })}
            onRetry={open}
          />
        ) : analysis?.status === 'ready' ? (
          <ImpactTargetSelector
            files={analysis.result.files}
            options={options}
            setOptions={setOptions}
            onSelectSingle={handleSelectSingle}
            busy={Boolean(impact.job && !impact.job.error)}
            onAnalyze={() => run()}
          />
        ) : (
          <div className="rk-ws-panel space-y-2">
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              {analysis?.status === 'loading' ? 'Preparing repository analysis…' : (analysis?.message || 'Analysis paused.')}
            </p>
            {analysis?.status === 'loading'
              ? <button type="button" className="rk-dna-button" onClick={analysis.cancel}>Cancel</button>
              : <button type="button" className="rk-dna-button" onClick={analysis?.retry}>Refresh Analysis</button>}
          </div>
        )}

        {found?.missing && (
          <div className="rk-ws-panel">
            <p role="status" className="text-xs text-[var(--text-secondary)]">{missingText(found, state.repoName)}</p>
          </div>
        )}
        {found && !found.missing && (
          <ImpactResults
            key={`trace:${last.id}`}
            impact={found}
            source={last.source}
            options={{ critical: picked.critical }}
            stale={false}
            rerun={({ critical }) => setPicked({ ...picked, critical })}
          />
        )}

        {kind === 'file' && impact.job && (
          <p role="status" className="text-xs text-[var(--text-muted)]">
            {impact.job.error || (impact.job.total ? `Analyzed ${impact.job.done} of ${impact.job.total}` : 'Analyzing impact…')}
          </p>
        )}

        {kind === 'file' && impact.stale && (
          <p role="alert" className="rk-smart-warning">
            Results reflect an earlier repository analysis. Select a file again to refresh.
          </p>
        )}

        {kind === 'file' && impact.result && (
          <ImpactResults
            key={impact.revision}
            impact={impact.result}
            source={impact.source}
            options={impact.options}
            stale={impact.stale || Boolean(impact.job && !impact.job.error)}
            rerun={run}
          />
        )}
      </div>
    </div>
  );
}
