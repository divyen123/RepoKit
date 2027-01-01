import { Check, Copy, Download, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import { planContext } from '../core/smartContext/contextPlan.js';
import { RECIPES, suggestCategory, TASK_CATEGORIES } from '../core/smartContext/retrieval.js';
import { isSkeletonSupported } from '../core/skeleton.js';
import { formatTokenCount } from '../core/tokenEstimator.js';
import { useSmartSearch } from '../hooks/useSmartSearch.js';
import CodePreview from './CodePreview.jsx';
import DebugError from './DebugError.jsx';
import SplitWorkspace from './SplitWorkspace.jsx';
import { AdvancedDisclosure, ModuleHeader } from './WorkspaceUI.jsx';
import SpringCheck from './SpringCheck.jsx';
import GlideSelect from './GlideSelect.jsx';

const BUDGETS = [8000, 16000, 32000, 64000, 128000];
const EMPTY_RECOMMENDATIONS = [];

function SourceDialog({ file, close }) {
  const ref = useRef(null);
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} className="rk-source-dialog" onClose={close} aria-label={'Source: ' + file.path}>
      <div className="rk-dna-toolbar mb-2">
        <strong className="font-mono-code text-xs">{file.path}</strong>
        <button type="button" className="rk-dna-button" onClick={close}>Close</button>
      </div>
      <CodePreview title="Source preview" content={file.content} showCopy={false} wrapLines />
    </dialog>
  );
}

function SmartWorkspace({ analysis }) {
  const { state, dispatch, effectiveAgentsMd, activeTokenCounter, isExactMode } = useWorkspace();
  const [task, setTask] = useState('');
  const [category, setCategory] = useState('Custom task');
  const [depth, setDepth] = useState(1);
  const [includeTests, setIncludeTests] = useState(true);
  const [includeConfig, setIncludeConfig] = useState(true);
  const [includeAgents, setIncludeAgents] = useState(true);
  const [budgetChoice, setBudgetChoice] = useState(String(state.packer.targetBudget || 32000));
  const [customBudget, setCustomBudget] = useState(state.packer.targetBudget || 32000);
  const [reserve, setReserve] = useState(2000);
  const [mode, setMode] = useState('full');
  const [perFileMode, setPerFileMode] = useState({});
  const [cacheFriendlyOrder, setCacheFriendlyOrder] = useState(false);
  const [format, setFormat] = useState('xml');
  const [request, setRequest] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [sort, setSort] = useState('relevance');
  const [previewPath, setPreviewPath] = useState('');
  const [hintPaths, setHintPaths] = useState([]);
  const [checklist, setChecklist] = useState('');
  const [hasChecklist, setHasChecklist] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!state.smartDraft) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setTask(state.smartDraft.task);
    setHintPaths(state.smartDraft.paths);
    setChecklist(state.smartDraft.checklist || '');
    setHasChecklist(Boolean(state.smartDraft.checklist));
    setRequest(null);
    dispatch({ type: 'CLEAR_SMART_DRAFT' });
  }, [state.smartDraft, dispatch]);

  const generatedTask = request ? request.task + (request.checklist ? '\n\nVerification checklist\n' + request.checklist : '') : '';
  const baselineOptions = useMemo(() => ({
    task: generatedTask,
    mode,
    perFileMode,
    cacheFriendlyOrder,
    format,
    includeAgents,
    agentsMdText: effectiveAgentsMd,
    packer: { ...state.packer, stripComments: false, maskSecretsInOutput: true },
    exact: isExactMode,
  }), [generatedTask, mode, perFileMode, cacheFriendlyOrder, format, includeAgents, effectiveAgentsMd, state.packer, isExactMode]);

  const search = useSmartSearch(analysis, state.files, request, baselineOptions, isExactMode, { skipBaseline: true });
  const budget = budgetChoice === 'custom' ? Math.max(1, Number(customBudget) || 1) : Number(budgetChoice);
  const allowance = Math.max(0, Number(reserve) || 0);
  const recommendations = search.results?.request === request && search.results ? search.results.items : EMPTY_RECOMMENDATIONS;
  const ready = Boolean(request && search.results?.request === request && search.phase === 'ready');
  const options = useMemo(() => ({
    files: state.files, analysis, ...baselineOptions, tokenCounter: activeTokenCounter,
  }), [state.files, analysis, baselineOptions, activeTokenCounter]);
  const plan = useMemo(() => ready ? planContext({
    ...options, recommendations, budget, reserve: allowance, overrides,
  }) : null, [ready, options, recommendations, budget, allowance, overrides]);

  const selected = useMemo(() => new Set(plan?.selected || []), [plan]);
  const sorted = useMemo(() => [...recommendations].sort((a, b) => {
    if (sort === 'path') return a.path.localeCompare(b.path);
    if (sort === 'tokens') return b.tokens - a.tokens || a.path.localeCompare(b.path);
    return b.score - a.score || a.path.localeCompare(b.path);
  }), [recommendations, sort]);

  function generate(event) {
    event.preventDefault();
    if (!task.trim()) return;
    setOverrides(Object.fromEntries(hintPaths.map((path) => [path, 'include'])));
    setRequest({
      task: task.trim(),
      checklist: checklist.trim(),
      category,
      depth,
      includeTests,
      includeConfig,
      limit: 100,
      hints: hintPaths,
    });
  }

  function applyRecipe(name) {
    const recipe = RECIPES.find((r) => r.name === name);
    if (recipe) { setTask(recipe.task); setCategory(recipe.category); setDepth(recipe.depth); }
  }

  async function copyBundle() {
    if (!plan?.bundle.text) return;
    const result = await copyToClipboard(plan.bundle.text);
    if (result.ok) {
      setCopied(true);
      setNotice('Context copied.');
      setTimeout(() => setCopied(false), 1800);
    } else setNotice(result.error);
  }

  function downloadBundle() {
    if (!plan?.bundle.text) return;
    downloadTextFile(
      `smart-context.${format === 'xml' ? 'xml' : 'md'}`,
      plan.bundle.text,
      format === 'xml' ? 'application/xml' : 'text/markdown;charset=utf-8',
    );
    setNotice('Context download requested.');
  }

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="Smart Context"
        description="Describe a task to rank relevant files and build a token-budgeted context bundle."
        badge={
          <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span>Budget</span>
            <GlideSelect
              options={[
                ...BUDGETS.map((b) => ({ value: String(b), label: `${b / 1000}k tok` })),
                { value: 'custom', label: 'Custom' },
              ]}
              value={String(budgetChoice)}
              onChange={setBudgetChoice}
              ariaLabel="Context token budget"
              size="sm"
              radius={8}
              menuWidth={150}
              align="right"
            />
          </div>
        }
      />

      <div className="min-h-0 flex-1">
        <SplitWorkspace>
          <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
            <div><DebugError analysis={analysis} files={state.files} apply={(draft) => {
              setTask(draft.task);
              setHintPaths(draft.paths);
              setCategory('Bug fixing');
              setIncludeTests(true);
              setChecklist('');
              setHasChecklist(false);
              setRequest(null);
            }} /></div>
            <form className="rk-ws-panel space-y-2.5" onSubmit={generate}>
              <label className="rk-handoff-adv-field">
                <span>Development task</span>
                <textarea
                  rows={3}
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  placeholder="Describe what you need to build, debug, or refactor…"
                />
              </label>
              {hintPaths.length > 0 && (
                <p className="rk-dna-hint">Pre-selected hints: {hintPaths.slice(0, 6).join(', ')}{hintPaths.length > 6 ? ` (+${hintPaths.length - 6})` : ''}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rk-dna-hint">
                  Auto-expands dependencies, tests, configs &amp; masks secrets.
                </span>
                <button type="submit" className="rk-cta rk-ws-btn inline-flex items-center gap-1.5" disabled={!task.trim()}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Generate Context</span>
                </button>
              </div>
            </form>

            {search.phase === 'indexing' && (
              <div className="rk-ws-panel flex items-center justify-between gap-2" role="status">
                <span className="text-xs text-[var(--text-muted)]">Indexing files · {search.done || 0}/{search.total || 0}</span>
                <button type="button" className="rk-dna-button" onClick={search.cancel}>Cancel</button>
              </div>
            )}
            {['error', 'cancelled'].includes(search.phase) && (
              <p role="status" className="text-xs text-[var(--warn-text)]">
                {search.message || 'Indexing cancelled.'}{' '}
                <button type="button" className="underline" onClick={search.retry}>Retry</button>
              </p>
            )}

            <section className="rk-ws-panel space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold">
                  Recommended Files {plan ? `(${selected.size} selected · ${isExactMode ? '' : '~'}${formatTokenCount(plan.bundle.totalTokens)} tok)` : ''}
                </h2>
              </div>
              {!ready && (
                <p className="rk-dna-hint">
                  {request ? 'Ranking relevant files…' : 'Enter a task above and click Generate Context.'}
                </p>
              )}
              {plan?.overBudget && (
                <p role="alert" className="rk-smart-warning">
                  Selected or pinned files exceed the {budget.toLocaleString()} token budget.
                </p>
              )}
              {sorted.map((rec) => (
                <article key={rec.path} className="border-t border-[var(--border-subtle)] py-2 first:border-t-0 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SpringCheck
                      checked={selected.has(rec.path)}
                      onChange={(next) => setOverrides((old) => ({ ...old, [rec.path]: next ? 'include' : 'exclude' }))}
                      boxSize={15}
                      boxRadius={4}
                      fontSize={12}
                      rowHeight={22}
                      color="var(--text-primary)"
                      className="rk-sc-truncate min-w-0 flex-1"
                      label={<span className="block truncate font-mono-code text-[var(--text-primary)]">{rec.path}</span>}
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      {isSkeletonSupported(rec.path) && (
                        <button
                          type="button"
                          className="rk-ws-ghost-btn"
                          aria-pressed={perFileMode[rec.path] === 'skeleton'}
                          title="Toggle signatures-only skeleton for this file"
                          onClick={() => setPerFileMode((old) => ({
                            ...old,
                            [rec.path]: old[rec.path] === 'skeleton' ? 'full' : 'skeleton',
                          }))}
                        >
                          {perFileMode[rec.path] === 'skeleton' ? 'Skel' : 'Full'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="rk-ws-ghost-btn"
                        aria-pressed={overrides[rec.path] === 'pin'}
                        onClick={() => setOverrides((old) => ({ ...old, [rec.path]: old[rec.path] === 'pin' ? 'auto' : 'pin' }))}
                      >
                        {overrides[rec.path] === 'pin' ? 'Pinned' : 'Pin'}
                      </button>
                      <button type="button" className="rk-ws-ghost-btn" onClick={() => setPreviewPath(rec.path)}>Preview</button>
                    </div>
                  </div>
                  <details className="mt-0.5 pl-5 text-[11px] text-[var(--text-muted)]">
                    <summary className="cursor-pointer select-none">Why recommended? · ~{formatTokenCount(rec.tokens)} tok</summary>
                    <p className="mt-0.5">{rec.reasons.join(' · ')}</p>
                  </details>
                </article>
              ))}
            </section>

            <AdvancedDisclosure
              title="Advanced Options"
              hint="Recipes, category, depth, mode, format & custom budget"
              onReset={() => {
                setCategory('Custom task');
                setDepth(1);
                setIncludeTests(true);
                setIncludeConfig(true);
                setIncludeAgents(true);
                setMode('full');
                setFormat('xml');
                setReserve(2000);
                setSort('relevance');
              }}
            >
              <div className="space-y-3">
                <div className="rk-handoff-adv-grid">
                  <div className="rk-handoff-adv-field">
                    <span>Recipe</span>
                    <GlideSelect
                      options={RECIPES.map((r) => ({ value: r.name, label: r.name }))}
                      value=""
                      placeholder="Choose a recipe…"
                      onChange={(v) => { if (v) applyRecipe(v); }}
                      ariaLabel="Recipe"
                      size="sm"
                      radius={8}
                      menuWidth={210}
                      className="w-full"
                    />
                  </div>
                  <div className="rk-handoff-adv-field">
                    <span>Task category</span>
                    <GlideSelect
                      options={TASK_CATEGORIES}
                      value={category}
                      onChange={setCategory}
                      ariaLabel="Task category"
                      size="sm"
                      radius={8}
                      menuWidth={200}
                      className="w-full"
                    />
                  </div>
                  <div className="rk-handoff-adv-field">
                    <span>Dependency depth</span>
                    <GlideSelect
                      options={[0, 1, 2, 3].map((d) => ({ value: String(d), label: String(d) }))}
                      value={String(depth)}
                      onChange={(v) => setDepth(Number(v))}
                      ariaLabel="Dependency depth"
                      size="sm"
                      radius={8}
                      menuWidth={140}
                      className="w-full"
                    />
                  </div>
                  <div className="rk-handoff-adv-field">
                    <span>Context mode</span>
                    <GlideSelect
                      options={[
                        { value: 'full', label: 'Full files' },
                        { value: 'skeleton', label: 'Skeleton (signatures)' },
                        { value: 'sections', label: 'Relevant sections' },
                        { value: 'summary', label: 'Structural summaries' },
                      ]}
                      value={mode}
                      onChange={setMode}
                      ariaLabel="Context mode"
                      size="sm"
                      radius={8}
                      menuWidth={200}
                      className="w-full"
                    />
                  </div>
                  <div className="rk-handoff-adv-field">
                    <span>Output format</span>
                    <GlideSelect
                      options={[
                        { value: 'xml', label: 'XML' },
                        { value: 'markdown', label: 'Markdown' },
                      ]}
                      value={format}
                      onChange={setFormat}
                      ariaLabel="Output format"
                      size="sm"
                      radius={8}
                      menuWidth={160}
                      className="w-full"
                    />
                  </div>
                  <div className="rk-handoff-adv-field">
                    <span>Sort results</span>
                    <GlideSelect
                      options={[
                        { value: 'relevance', label: 'Relevance' },
                        { value: 'tokens', label: 'Tokens' },
                        { value: 'path', label: 'Path' },
                      ]}
                      value={sort}
                      onChange={setSort}
                      ariaLabel="Sort results"
                      size="sm"
                      radius={8}
                      menuWidth={160}
                      className="w-full"
                    />
                  </div>
                  <label className="rk-handoff-adv-field">
                    <span>Reserved output tokens</span>
                    <input type="number" min="0" value={reserve} onChange={(e) => setReserve(e.target.value)} />
                  </label>
                  {budgetChoice === 'custom' && (
                    <label className="rk-handoff-adv-field">
                      <span>Custom budget tokens</span>
                      <input type="number" min="1" value={customBudget} onChange={(e) => setCustomBudget(e.target.value)} />
                    </label>
                  )}
                </div>
                {hasChecklist && (
                  <label className="rk-handoff-adv-field">
                    <span>Verification checklist</span>
                    <textarea rows={4} value={checklist} onChange={(e) => setChecklist(e.target.value)} />
                  </label>
                )}
                <div className="flex flex-wrap gap-3">
                  <SpringCheck checked={includeTests} onChange={setIncludeTests} label="Include tests" boxSize={16} boxRadius={5} fontSize={12} rowHeight={22} color="var(--text-secondary)" />
                  <SpringCheck checked={includeConfig} onChange={setIncludeConfig} label="Include config" boxSize={16} boxRadius={5} fontSize={12} rowHeight={22} color="var(--text-secondary)" />
                  <SpringCheck checked={includeAgents} onChange={setIncludeAgents} label="Include AGENTS.md" boxSize={16} boxRadius={5} fontSize={12} rowHeight={22} color="var(--text-secondary)" />
                  <SpringCheck checked={cacheFriendlyOrder} onChange={setCacheFriendlyOrder} label="Cache-friendly order" boxSize={16} boxRadius={5} fontSize={12} rowHeight={22} color="var(--text-secondary)" />
                </div>
                <div className="rk-dna-actions">
                  <button type="button" className="rk-dna-button" onClick={() => setCategory(suggestCategory(task))}>Suggest category</button>
                  {plan && (
                    <>
                      <button type="button" className="rk-dna-button" onClick={() => {
                        dispatch({ type: 'SET_CHECKED_PATHS', paths: [...selected] });
                        dispatch({ type: 'SET_ACTIVE_TAB', tab: 'packer' });
                      }}>Open in Packer</button>
                      <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('context-selection.json', JSON.stringify({ version: 1, category, budget, mode, format, files: [...selected].sort() }, null, 2), 'application/json')}>Export manifest</button>
                    </>
                  )}
                </div>
              </div>
            </AdvancedDisclosure>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="rk-handoff-toolbar" role="toolbar" aria-label="Smart Context export actions">
              <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5">
                {plan && (
                  <>
                    <button
                      type="button"
                      className="rk-dna-button"
                      onClick={() => dispatch({ type: 'SEND_HANDOFF_SOURCE', source: { name: 'Smart Context bundle', text: plan.bundle.text, kind: 'context', format } })}
                    >
                      Send to handoff
                    </button>
                    <button type="button" className="rk-dna-button inline-flex items-center gap-1" onClick={downloadBundle}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download</span>
                    </button>
                    <button type="button" className="rk-cta rk-ws-btn inline-flex items-center gap-1" onClick={copyBundle}>
                      {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            {notice && <p role="status" className="px-1 text-xs text-[var(--text-muted)]">{notice}</p>}
            <CodePreview
              title="Context Preview"
              content={plan?.bundle.text || ''}
              tokenCounter={activeTokenCounter}
              isExactTokens={isExactMode}
              showCopy={false}
              emptyMessage="Enter a task and generate context to preview your bundle here."
            />
          </div>
        </SplitWorkspace>
      </div>

      {previewPath && state.files[previewPath] && (
        <SourceDialog file={state.files[previewPath]} close={() => setPreviewPath('')} />
      )}
    </div>
  );
}

export default function SmartContext() {
  const analysis = useSharedAnalysis();
  if (analysis?.status === 'ready') return <SmartWorkspace key={analysis.result.fingerprint} analysis={analysis.result} />;
  return (
    <div className="rk-module-shell">
      <ModuleHeader title="Smart Context" description="Task-driven file ranking and budgeted context bundles." />
      <div className="rk-module-body">
        <div className="rk-ws-panel space-y-2">
          <p role="status" className="text-xs text-[var(--text-secondary)]">
            {analysis?.status === 'loading' ? 'Preparing repository analysis…' : (analysis?.message || 'Analysis paused.')}
          </p>
          {analysis?.status === 'loading'
            ? <button type="button" className="rk-dna-button" onClick={analysis.cancel}>Cancel</button>
            : <button type="button" className="rk-dna-button" onClick={analysis?.retry}>Refresh Analysis</button>}
        </div>
      </div>
    </div>
  );
}
