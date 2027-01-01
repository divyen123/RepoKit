import {
  GitCompare,
  Play,
  Plus,
  Save,
  Workflow,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import PinButton from '../../components/PinButton.jsx';
import RetryNotice from '../../components/RetryNotice.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { useSaas } from '../../context/useSaas.js';
import { apiRequest } from '../../core/apiClient.js';
import { diffLines } from '../../core/diff.js';
import { readSchema } from '../../core/jsonSchema.js';
import { mentionsPin } from '../../core/pin.js';
import { applyLiveResults, liveCases, matchingPrompt, promptRecord } from '../../core/promptCases.js';
import CaseMatrix from './CaseMatrix.jsx';
import Reliability from './Reliability.jsx';
import {
  evaluateVersionModel,
  extractPromptVariables,
  MODEL_CATALOG,
  SAMPLE_PROMPT_WORKSPACE,
} from '../../core/promptEval.js';
import PromptEnhancer from './PromptEnhancer.jsx';
import PromptTableCheck from './PromptTableCheck.jsx';

const JsonEditor = lazy(() => import('../../components/JsonEditor.jsx'));

const EVALUATOR_OPTIONS = [
  { value: 'json_schema', label: 'JSON Schema' },
  { value: 'json_valid', label: 'Valid JSON' },
  { value: 'regex', label: 'Regex Match' },
  { value: 'contains', label: 'Contains Expected' },
  { value: 'exact', label: 'Exact Match' },
];

// Keep an offline draft through first sign-in. Leaving a project drops its cases and pending responses.
export default function PromptEvalSuite(props) {
  const { activeProject } = useSaas();
  const id = activeProject?.id;
  const [scope, setScope] = useState({ id, revision: 0 });
  if (scope.id !== id) setScope({ id, revision: scope.revision + (scope.id ? 1 : 0) });
  return <PromptWorkspace {...props} key={scope.revision} />;
}

function PromptWorkspace({ active, subView = 'eval', onChangeSubView, onStatsChange, onShowImpact, onCheckResult, dbSchema = null, repoFiles = null, repoName = '' }) {
  const { isConnected, activeProject } = useSaas();
  const { pin } = useFollow();
  const [versions, setVersions] = useState(SAMPLE_PROMPT_WORKSPACE.versions);
  const [activeVersionId, setActiveVersionId] = useState('v2');
  const [baselineId, setBaselineId] = useState('v1');
  const [cases, setCases] = useState(SAMPLE_PROMPT_WORKSPACE.cases);
  const [compareModelId, setCompareModelId] = useState(MODEL_CATALOG[0].id);
  const [evaluator, setEvaluator] = useState(SAMPLE_PROMPT_WORKSPACE.evaluator);
  const [showDiff, setShowDiff] = useState(false);
  const [runnerNote, setRunnerNote] = useState('');
  const [savedPrompts, setSavedPrompts] = useState([]);
  const [recentRunsCount, setRecentRunsCount] = useState(0);
  const [loadedProjectId, setLoadedProjectId] = useState('');
  const [loadProblem, setLoadProblem] = useState(null);
  const [loadRound, setLoadRound] = useState(0);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [runningLive, setRunningLive] = useState(false);

  const projectId = activeProject?.id;

  useEffect(() => {
    if (!isConnected || !projectId) return undefined;
    let cancelled = false;
    Promise.all([
      apiRequest(`/api/projects/${projectId}/prompts`),
      apiRequest(`/api/projects/${projectId}/evals`),
    ]).then(([promptsRes, runsRes]) => {
      if (cancelled) return;
      setSavedPrompts(Array.isArray(promptsRes?.prompts) ? promptsRes.prompts : []);
      setRecentRunsCount(Array.isArray(runsRes?.runs) ? runsRes.runs.length : 0);
      setLoadedProjectId(projectId);
      setLoadProblem(null);
    }).catch((err) => {
      if (!cancelled) setLoadProblem({ projectId, text: err.message });
    });
    return () => { cancelled = true; };
  }, [isConnected, projectId, loadRound]);

  const isLoaded = isConnected && loadedProjectId === projectId;
  const problem = isConnected && loadProblem?.projectId === projectId ? loadProblem : null;

  useEffect(() => {
    onStatsChange?.(isLoaded ? { saved: savedPrompts.length, runs: recentRunsCount } : null);
  }, [onStatsChange, isLoaded, savedPrompts.length, recentRunsCount]);

  const activeVersion = versions.find((v) => v.id === activeVersionId) || versions[0];
  const promptTarget = { kind: 'prompt', name: activeVersion.label, versionId: activeVersion.id, texts: [activeVersion.systemPrompt || '', activeVersion.userTemplate || ''] };
  const namesPin = mentionsPin(pin, [...promptTarget.texts, evaluator.type === 'json_schema' ? evaluator.schema : ''].join('\n'));
  const prevVersion = versions.find((v) => v.id === baselineId && v !== activeVersion) || versions.find((v) => v !== activeVersion);
  const detectedVars = useMemo(
    () => extractPromptVariables(`${activeVersion.systemPrompt}\n${activeVersion.userTemplate}`),
    [activeVersion.systemPrompt, activeVersion.userTemplate],
  );

  const previousEval = useMemo(
    () => evaluateVersionModel({
      version: prevVersion,
      modelId: compareModelId,
      cases,
      evaluator,
    }),
    [prevVersion, compareModelId, evaluator, cases],
  );

  const modelSummaries = useMemo(
    () => MODEL_CATALOG.map((model) => ({
      model,
      stats: evaluateVersionModel({
        version: activeVersion,
        modelId: model.id,
        cases,
        evaluator,
      }),
    })),
    [activeVersion, evaluator, cases],
  );
  const activeEval = modelSummaries.find(({ model }) => model.id === compareModelId).stats;

  const versionDiff = useMemo(
    () => (showDiff ? diffLines(prevVersion.userTemplate, activeVersion.userTemplate) : { rows: [], added: 0, removed: 0 }),
    [showDiff, prevVersion.userTemplate, activeVersion.userTemplate],
  );

  const maxLatency = Math.max(1, ...modelSummaries.map((s) => s.stats.avgLatencyMs));
  const maxCost = Math.max(0.00001, ...modelSummaries.map((s) => s.stats.totalCostUsd));

  const schemaProblem = useMemo(
    () => (evaluator.type === 'json_schema' ? readSchema(evaluator.schema).problem : ''),
    [evaluator.type, evaluator.schema],
  );
  const setSchema = useCallback((schema) => setEvaluator((prev) => ({ ...prev, schema })), []);

  function updateVersion(patch) {
    setVersions((prev) => prev.map((v) => (v.id === activeVersion.id ? { ...v, ...patch } : v)));
  }

  function handleCloneVersion() {
    const nextNum = versions.length + 1;
    const id = `v${nextNum}`;
    setVersions((prev) => [
      ...prev,
      {
        ...activeVersion,
        id,
        label: `${id} — Clone of ${activeVersion.id}`,
      },
    ]);
    setActiveVersionId(id);
  }

  function loadAgain() {
    setLoadProblem((prev) => prev && { ...prev, isRetrying: true });
    setLoadRound((prev) => prev + 1);
  }

  async function handleSavePrompt() {
    if (!isConnected || !projectId) {
      setRunnerNote('Sign in and select a project in the top-right header pill to save prompt versions to PostgreSQL.');
      return;
    }
    setSavingPrompt(true);
    setRunnerNote('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/prompts`, {
        method: 'POST',
        body: promptRecord(activeVersion),
      });
      if (isLoaded) setSavedPrompts((prev) => [res.prompt, ...prev]);
      else loadAgain(); // without the others, this one would look like all there is
      setRunnerNote(`Saved "${res.prompt.label}" to PostgreSQL.`);
    } catch (err) {
      setRunnerNote(`Save failed: ${err.message}`);
    } finally {
      setSavingPrompt(false);
    }
  }

  async function handleRunLiveEval() {
    if (!isConnected || !projectId) {
      setRunnerNote('Sign in and select a project in the top-right header pill to store encrypted API keys and run live model evaluations.');
      return;
    }
    if (!isLoaded) {
      setRunnerNote('Live eval not started. Your saved prompts are not loaded yet.');
      return;
    }
    const matchingSaved = matchingPrompt(savedPrompts, activeVersion);
    if (!matchingSaved) {
      setRunnerNote('Save this exact prompt with “Save Version” before running a live evaluation.');
      return;
    }
    const submitted = liveCases(cases, detectedVars, evaluator);
    if (submitted.problem) {
      setRunnerNote(`Live eval not started. ${submitted.problem}`);
      return;
    }
    const provider = MODEL_CATALOG.find(({ id }) => id === compareModelId).provider;
    let schemaObj;
    if (evaluator.type === 'json_schema') {
      if (schemaProblem) {
        setRunnerNote(`Live eval not started. ${schemaProblem}`);
        return;
      }
      schemaObj = readSchema(evaluator.schema).schema;
    }
    setRunningLive(true);
    setRunnerNote('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/evals/run`, {
        method: 'POST',
        timeoutMs: 100_000, // models that think before answering can take longer than the default
        body: {
          promptId: matchingSaved.id,
          provider,
          model: compareModelId,
          evaluator: { type: evaluator.type, pattern: evaluator.pattern || undefined, schema: schemaObj },
          cases: submitted.cases,
        },
      });
      setCases((items) => applyLiveResults(items, cases, activeVersion, compareModelId, res.run.results));
      setRecentRunsCount((c) => c + 1);
      const failed = res.run.results.filter((r) => !r.pass);
      const why = failed.length ? ` Failed: ${failed.map((r) => `${r.caseId} (${r.reason})`).join('; ')}.` : '';
      setRunnerNote(`Completed live eval for ${activeVersion.id} · ${compareModelId} (${res.run.passRate}% pass, ${res.run.totalTokens} tokens, $${res.run.estimatedCostUsd}).${why}`);
    } catch (err) {
      setRunnerNote(`Live eval failed: ${err.message}`);
    } finally {
      setRunningLive(false);
    }
  }

  function handleSendEnhancedToEditor(enhancedText) {
    updateVersion({ userTemplate: enhancedText });
    onChangeSubView?.('eval');
  }

  if (subView === 'enhance') {
    return <PromptEnhancer onSendToEditor={handleSendEnhancedToEditor} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-base)]">
      <div className="flex flex-wrap items-center justify-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-2.5">
        <GlideSelect
          options={versions.map((v) => ({ value: v.id, label: v.label }))}
          value={activeVersionId}
          onChange={setActiveVersionId}
          ariaLabel="Prompt version"
          size="sm"
          radius={8}
          menuWidth={220}
          className="rk-compact-glide"
          surfaceColor="var(--bg-elevated)"
          highlightColor="var(--bg-hover)"
        />
        <GlideSelect
          options={MODEL_CATALOG.map((m) => ({ value: m.id, label: m.label }))}
          value={compareModelId}
          onChange={setCompareModelId}
          ariaLabel="Model for eval matrix"
          size="sm"
          radius={8}
          menuWidth={185}
          className="rk-compact-glide"
          surfaceColor="var(--bg-elevated)"
          highlightColor="var(--bg-hover)"
        />
        <button type="button" onClick={handleCloneVersion} className="rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Clone Version
        </button>
        <button
          type="button"
          title="Find this prompt in your project and see what depends on it"
          onClick={() => onShowImpact(promptTarget)}
          className="rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
        >
          <Workflow className="h-3.5 w-3.5" aria-hidden="true" /> See What Uses It
        </button>
        <PinButton target={promptTarget}>Follow</PinButton>
        {active && <Reliability key={projectId} busy={runningLive} project={isLoaded ? projectId : null} saved={savedPrompts}
          version={activeVersion} baseline={prevVersion} modelId={compareModelId} cases={cases} evaluator={evaluator} />}
        <button
          type="button"
          disabled={savingPrompt || !isConnected}
          title={isConnected ? 'Save current prompt version to PostgreSQL' : 'Connect to PostgreSQL in the header pill to save'}
          onClick={() => void handleSavePrompt()}
          className="rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" /> {savingPrompt ? 'Saving…' : 'Save Version'}
        </button>
        <button
          type="button"
          disabled={runningLive}
          onClick={() => void handleRunLiveEval()}
          className="rk-cta rk-ws-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" /> {runningLive ? 'Running…' : 'Run Live Eval'}
        </button>
      </div>

      {/* Cards beside each other share a row, so they start and end at the same height. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-auto p-5 md:grid-cols-2">
          {problem && (
            <RetryNotice className="col-span-full" button={problem.isRetrying ? 'Loading…' : 'Try again'} isBusy={problem.isRetrying} onRetry={loadAgain}>
              Your saved prompts and past runs could not be loaded. {problem.text}
            </RetryNotice>
          )}
          {runnerNote && (
            <p role="status" className="col-span-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 text-xs text-[var(--text-secondary)]">
              {runnerNote}
            </p>
          )}

          <section className="flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">Prompt Editor · {activeVersion.label}</h2>
              <button
                type="button"
                onClick={() => setShowDiff((v) => !v)}
                className="rk-ws-ghost-btn inline-flex items-center gap-1 text-xs"
              >
                <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                {showDiff ? 'Hide Diff' : `Diff vs ${prevVersion.id}`}
              </button>
            </div>

            {namesPin && (
              <p role="status" className="rk-follow is-pinned mt-3 rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)]">
                This prompt names <code className="font-mono-code">{pin.column || pin.key}</code>, which you’re following.
              </p>
            )}

            <label className="mt-3 block">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">System Prompt</span>
              <textarea
                rows={2}
                value={activeVersion.systemPrompt}
                onChange={(e) => updateVersion({ systemPrompt: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>

            <label className="mt-3 flex grow flex-col">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">User Template</span>
              <textarea
                rows={6}
                value={activeVersion.userTemplate}
                onChange={(e) => updateVersion({ userTemplate: e.target.value })}
                className="mt-1 w-full grow rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[var(--text-muted)]">Variables:</span>
              {detectedVars.length > 0 ? detectedVars.map((name) => (
                <span key={name} className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--accent-text)]">
                  {`{{${name}}}`}
                </span>
              )) : <span className="text-[11px] text-[var(--text-muted)]">None</span>}
            </div>

            {showDiff && (
              <pre aria-label="Prompt version diff" className="mt-3 max-h-44 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono-code text-[11px]">
                {versionDiff.rows.map((line, i) => (
                  <div
                    key={`${line.type}-${i}`}
                    className={
                      line.type === 'add'
                        ? 'text-[var(--ok-text)]'
                        : line.type === 'remove'
                          ? 'text-[var(--err-text)]'
                          : 'text-[var(--text-muted)]'
                    }
                  >
                    {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                    {line.text}
                  </div>
                ))}
              </pre>
            )}
          </section>

          <div className="@container flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 @xs:grid-cols-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 @md:p-4">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Pass rate ({activeVersion.id})</p>
              <p className="rk-nums mt-1 text-base @md:text-xl font-semibold text-[var(--text-primary)]">
                {activeEval.tested ? `${activeEval.passRate}%` : 'Untested'} <span className="text-xs font-normal text-[var(--text-muted)]">({activeEval.passed}/{activeEval.tested})</span>
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 @md:p-4">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Estimated tokens</p>
              <p className="rk-nums mt-1 text-base @md:text-xl font-semibold text-[var(--text-primary)]">{activeEval.totalTokens}</p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 @md:p-4">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Estimated cost</p>
              <p className="rk-nums mt-1 text-base @md:text-xl font-semibold text-[var(--text-primary)]">${activeEval.totalCostUsd.toFixed(5)}</p>
            </div>
          </div>

          <section className="grow rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">Model Comparison ({activeVersion.id})</h2>
            <div className="mt-3 space-y-3">
              {modelSummaries.map(({ model, stats }) => (
                <div key={model.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-xs @md:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="col-span-full flex items-baseline justify-between gap-2 @md:col-span-1 @md:block">
                    <p className="font-medium text-[var(--text-primary)]">{model.label}</p>
                    <p className="rk-nums text-[11px] text-[var(--text-muted)]">{stats.tested ? `${stats.passRate}% pass · ${stats.tested}/${stats.total} tested` : 'Untested'}</p>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                      <span>Latency</span>
                      <span className="rk-nums">{stats.avgLatencyMs ? `${stats.avgLatencyMs} ms` : '—'}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full bg-[var(--info-text)]"
                        style={{ width: `${Math.round((stats.avgLatencyMs / maxLatency) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                      <span>Est. Cost</span>
                      <span className="rk-nums">${stats.totalCostUsd.toFixed(5)}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.max(4, Math.round((stats.totalCostUsd / maxCost) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
          </div>

          <section className="flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">Evaluator</h2>
              <GlideSelect
                options={EVALUATOR_OPTIONS}
                value={evaluator.type}
                onChange={(type) => setEvaluator((prev) => ({ ...prev, type }))}
                ariaLabel="Evaluator type"
                size="sm"
                radius={8}
                menuWidth={170}
                surfaceColor="var(--bg-elevated)"
                highlightColor="var(--bg-hover)"
              />
            </div>
            {evaluator.type === 'regex' && (
              <input
                type="text"
                value={evaluator.pattern}
                onChange={(e) => setEvaluator((prev) => ({ ...prev, pattern: e.target.value }))}
                placeholder="billing|security|bug"
                aria-label="Regex pattern"
                className="mt-3 h-8 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            )}
            {evaluator.type === 'json_schema' && (
              <>
                <div className="mt-3 h-80 min-h-40 shrink-0 grow resize-y overflow-hidden">
                  <Suspense fallback={<p role="status" className="p-2 text-xs text-[var(--text-muted)]">Loading editor…</p>}>
                    <JsonEditor value={evaluator.schema} onChange={setSchema} ariaLabel="JSON schema evaluator" />
                  </Suspense>
                </div>
                {schemaProblem && <p role="alert" className="mt-2 text-[11px] text-[var(--err-text)]">{schemaProblem}</p>}
              </>
            )}
          </section>

          <PromptTableCheck evaluator={evaluator} onChangeSchema={setSchema} onResult={onCheckResult} dbSchema={dbSchema} repoFiles={repoFiles} repoName={repoName} />

          <CaseMatrix cases={cases} onChange={(next) => { setCases(next); setRunnerNote(''); }} names={detectedVars}
            version={activeVersion} versions={versions} baseline={prevVersion} setBaseline={setBaselineId}
            evaluator={evaluator} current={activeEval} previous={previousEval} busy={runningLive} />
      </div>
    </div>
  );
}
