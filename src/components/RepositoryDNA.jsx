import { FileCode2, RefreshCw, Search, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { buildFootprint, FOOTPRINT_STYLES } from '../core/handoff/footprint.js';
import { SCOPE_LEVELS, scopeSummary } from '../core/handoff/scope.js';
import { formatBytes, formatTokenCount } from '../core/tokenEstimator.js';
import { useScopeResult } from '../hooks/useScopeResult.js';
import CodePreview from './CodePreview.jsx';
import { AdvancedDisclosure, ModuleHeader } from './WorkspaceUI.jsx';
import GlideSelect from './GlideSelect.jsx';

const RepositoryGraph = lazy(() => import('./RepositoryGraph.jsx'));
const LANGUAGE_COLORS = ['#6383df', '#54a777', '#9b75d4', '#ce8051', '#3f9e9b', '#b79648', '#bc6b9f', '#85858e'];

function SourceDialog({ file, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="rk-source-dialog" onClose={onClose} aria-label={'Source: ' + file.path}>
      <div className="rk-dna-toolbar mb-2">
        <strong className="font-mono-code text-xs">{file.path}</strong>
        <button type="button" className="rk-dna-button" onClick={onClose} aria-label="Close source preview"><X size={14} /></button>
      </div>
      <CodePreview title="Source preview" content={file.content} showCopy={false} wrapLines />
    </dialog>
  );
}

/** Which Scope Check group the file is in, and why. */
function ScopeNote({ entry }) {
  const level = SCOPE_LEVELS.find((item) => item.id === entry.level);
  return (
    <div className="rk-inspector-block" role="group" aria-label="Scope Check">
      <h3 style={{ color: FOOTPRINT_STYLES[entry.level].color }}>{level.label}</h3>
      <p>{entry.note}. {entry.reason}</p>
    </div>
  );
}

function Inspector({ file, scopeEntry, onSelect, onFocus, onAdd, onPreview }) {
  if (!file) {
    return (
      <section className="rk-dna-card space-y-2">
        <h2 className="text-xs font-semibold">Node Details</h2>
        {scopeEntry ? (
          <>
            <p className="rk-inspector-path font-medium">{scopeEntry.path}</p>
            <ScopeNote entry={scopeEntry} />
            <p className="rk-dna-hint">RepoKit has no contents for this file, so it can’t show its links. It was deleted, isn’t created yet, or is an image or a large file.</p>
          </>
        ) : (
          <p className="rk-dna-hint">Select a file node from the graph or list to inspect imports, exports, and related tests.</p>
        )}
      </section>
    );
  }
  const linkGroup = (title, paths) => (
    <div className="rk-inspector-block">
      <h3>{title} <span>({paths.length})</span></h3>
      {paths.length
        ? paths.map((p) => <button type="button" key={p} className="rk-path-link" onClick={() => onSelect(p)}>{p}</button>)
        : <p className="rk-dna-hint">None detected</p>}
    </div>
  );
  return (
    <section className="rk-dna-card rk-inspector">
      <div className="rk-dna-section-heading">
        <h2 className="text-xs font-semibold">Node Details</h2>
        <FileCode2 size={15} className="text-[var(--text-muted)]" aria-hidden="true" />
      </div>
      <p className="rk-inspector-path font-medium">{file.path}</p>
      {scopeEntry && <ScopeNote entry={scopeEntry} />}
      <dl className="rk-file-facts">
        {[
          ['Language', file.language],
          ['Layer', file.classification],
          ['Size', formatBytes(file.size)],
          ['Tokens', '~' + formatTokenCount(file.tokenCount)],
        ].map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <div className="rk-dna-actions">
        <button type="button" className="rk-dna-button" onClick={onPreview}>Preview</button>
        <button type="button" className="rk-dna-button" onClick={() => onAdd([file.path])}>Add to Packer</button>
        <button type="button" className="rk-dna-button" disabled={!file.outgoing.length} onClick={() => onAdd([file.path, ...file.outgoing])}>+ Dependencies</button>
        <button type="button" className="rk-dna-button" onClick={onFocus}>Focus</button>
      </div>
      {linkGroup('Incoming', file.incoming)}
      {linkGroup('Outgoing', file.outgoing)}
      {linkGroup('Related tests', file.test ? [] : file.relatedTests)}
      <div className="rk-inspector-block"><h3>Exports</h3><p>{file.exports.join(', ') || 'None detected'}</p></div>
      <div className="rk-inspector-block"><h3>Symbols</h3><p>{file.symbols.map((s) => `${s.name} (${s.kind}, L${s.line})`).join(', ') || 'None detected'}</p></div>
    </section>
  );
}

function DNAWorkspace({ analysis, onRefresh }) {
  const { state, dispatch } = useWorkspace();
  const [jump, setJump] = useState(state.dnaFocus);
  const [selected, setSelected] = useState(jump?.path || '');
  const [viewMode, setViewMode] = useState('graph');
  const [nodeLimit, setNodeLimit] = useState(80);
  const [measure, setMeasure] = useState('files');
  const [query, setQuery] = useState('');
  const [listLimit, setListLimit] = useState(80);
  const [preview, setPreview] = useState(false);
  const [focusRequest, setFocusRequest] = useState(jump);
  const [notice, setNotice] = useState('');

  // This tab stays loaded once opened, so a jump from another tool has to be picked up here.
  if (state.dnaFocus !== jump) {
    setJump(state.dnaFocus);
    if (state.dnaFocus) {
      if (state.dnaFocus.path) setSelected(state.dnaFocus.path);
      setViewMode('graph');
      setFocusRequest(state.dnaFocus);
    }
  }

  const { start, unread, result } = useScopeResult(analysis);
  const footprint = useMemo(
    () => (start ? buildFootprint(start, result, [...Object.keys(state.files), ...unread.map(([path]) => path)]) : null),
    [start, result, state.files, unread],
  );
  const footprintText = !start ? '' : result ? scopeSummary(result)
    : 'This is the plan before the agent starts. Open the project again when it’s done to see what changed.';
  const isOtherProject = Boolean(start && start.repository !== state.repoName);

  const byPath = useMemo(() => new Map(analysis.files.map((f) => [f.path, f])), [analysis]);
  const file = byPath.get(selected);
  const matches = useMemo(
    () => analysis.files.filter((f) => f.path.toLowerCase().includes(query.toLowerCase())),
    [analysis, query],
  );
  const totalMeasure = analysis.languages.reduce((n, l) => n + l[measure], 0) || 1;
  const m = analysis.metrics;
  const stackItems = useMemo(
    () => [...new Set([...analysis.languages.filter((l) => l.sourceLines > 0).map((l) => l.language), ...analysis.frameworks])].slice(0, 10),
    [analysis],
  );

  function add(paths) {
    dispatch({ type: 'SET_PATHS_CHECKED', paths, checked: true });
    setNotice(`Added ${paths.length} file(s) to Context Packer.`);
  }
  function focus(path) {
    setSelected(path);
    setViewMode('graph');
    setFocusRequest({ path });
  }

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="Repository DNA"
        description={`Architecture overview and static dependency graph for ${analysis.name}.`}
        actions={
          <>
            <div className="rk-dna-segment" role="group" aria-label="View mode">
              <button type="button" aria-pressed={viewMode === 'graph'} onClick={() => setViewMode('graph')}>Graph</button>
              <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>List</button>
            </div>
            <button type="button" className="rk-dna-button inline-flex items-center gap-1" onClick={onRefresh}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </>
        }
      />

      <div className="rk-module-body rk-scroll">
        <div className="rk-ws-panel flex flex-wrap items-center justify-between gap-2.5">
          <div className="rk-dna-stack-row">
            {stackItems.length
              ? stackItems.map((item) => <span key={item} className="rk-stack-chip">{item}</span>)
              : <span className="rk-dna-hint">No source languages or frameworks detected.</span>}
          </div>
          <div className="rk-dna-compact-stats">
            <span><strong>{m.files}</strong> files</span>
            <span><strong>{m.folders}</strong> folders</span>
            <span><strong>{m.sourceLines.toLocaleString()}</strong> lines</span>
            <span><strong>{m.internal}</strong> links</span>
            <span><strong>{m.tests}</strong> tests</span>
            <span><strong>{m.coverage}%</strong> parsed</span>
          </div>
        </div>

        {notice && <p role="status" className="text-xs text-[var(--ok-text)]">{notice}</p>}

        <div id="rk-dna-graph" className="rk-dna-graph-grid">
          {viewMode === 'graph' ? (
            <Suspense fallback={<section className="rk-dna-card">Loading graph…</section>}>
              <RepositoryGraph
                analysis={analysis}
                selected={selected}
                onSelect={setSelected}
                focusRequest={focusRequest}
                nodeLimit={nodeLimit}
                footprint={footprint}
                footprintText={footprintText}
                footprintWarning={isOtherProject ? `This starting point is for ${start.repository || 'another project'}, but ${state.repoName} is open.` : ''}
                onSendCycle={(cycle) => {
                  const text = [
                    '# Circular Dependency Report',
                    '',
                    'Review and propose a safe refactor to break the following circular import chain:',
                    '',
                    ...cycle.files.map((p, i) => `${i + 1}. \`${p}\``),
                  ].join('\n');
                  dispatch({ type: 'SEND_HANDOFF_SOURCE', source: { name: `Cycle ${cycle.index + 1} (${cycle.files.length} files)`, text, kind: 'report' } });
                }}
              />
            </Suspense>
          ) : (
            <section className="rk-dna-card" aria-label="Dependency list">
              <div className="rk-dna-section-heading">
                <h2 className="text-xs font-semibold">Files &amp; Dependencies</h2>
                <span>{matches.length} files</span>
              </div>
              <label className="rk-dna-search">
                <Search size={14} aria-hidden="true" />
                <input
                  value={query}
                  placeholder="Search file paths…"
                  onChange={(e) => { setQuery(e.target.value); setListLimit(80); }}
                />
              </label>
              <div className="rk-dependency-list">
                {matches.slice(0, listLimit).map((f) => (
                  <button type="button" key={f.path} aria-pressed={selected === f.path} onClick={() => setSelected(f.path)}>
                    <span>{f.path}</span>
                    <small>{f.incoming.length} in · {f.outgoing.length} out</small>
                  </button>
                ))}
              </div>
              {!matches.length && <p className="rk-dna-hint">No matching files.</p>}
              {matches.length > listLimit && (
                <button type="button" className="rk-dna-button" onClick={() => setListLimit((n) => n + 100)}>Show more</button>
              )}
            </section>
          )}

          <div id="rk-file-inspector">
            <Inspector
              file={file}
              scopeEntry={footprint?.find((entry) => entry.path === selected)}
              onSelect={setSelected}
              onFocus={() => focus(selected)}
              onAdd={add}
              onPreview={() => setPreview(true)}
            />
          </div>
        </div>

        <AdvancedDisclosure
          title="View Details & Options"
          hint={`${analysis.findings.length} findings · ${analysis.routes.length} routes · ${analysis.models.length} models`}
          onReset={() => setNodeLimit(80)}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>Graph node limit</span>
                <GlideSelect
                  options={[40, 80, 120, 200].map((n) => ({ value: String(n), label: String(n) }))}
                  value={String(nodeLimit)}
                  onChange={(v) => setNodeLimit(Number(v))}
                  ariaLabel="Graph node limit"
                  size="sm"
                  radius={8}
                  menuWidth={120}
                />
              </div>
              <span className="rk-dna-hint font-mono-code">Fingerprint: {analysis.fingerprint}</span>
            </div>

            <div className="rk-dna-stats">
              {[
                ['Packages', m.packages],
                ['API routes', m.routes],
                ['Entry points', m.entries],
                ['Models', analysis.models.length],
              ].map(([label, value]) => (
                <div key={label}><span>{label}</span><strong>{value}</strong></div>
              ))}
            </div>

            <div>
              <div className="rk-dna-section-heading">
                <h3 className="text-xs font-semibold">Language distribution</h3>
                <div className="rk-dna-segment" role="group" aria-label="Distribution measure">
                  {[['files', 'Files'], ['sourceLines', 'Source lines']].map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={measure === key} onClick={() => setMeasure(key)}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="rk-language-bar">
                {analysis.languages.filter((l) => l[measure] > 0).map((l, i) => (
                  <span key={l.language} title={`${l.language}: ${l[measure]}`} style={{ width: `${(100 * l[measure]) / totalMeasure}%`, background: LANGUAGE_COLORS[i % LANGUAGE_COLORS.length] }} />
                ))}
              </div>
              <div className="rk-language-list">
                {analysis.languages.map((l, i) => (
                  <span key={l.language}>
                    <i style={{ background: LANGUAGE_COLORS[i % LANGUAGE_COLORS.length] }} />
                    {l.language} <b>{l[measure].toLocaleString()}</b>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold">Architecture findings ({analysis.findings.length})</h3>
              {!analysis.findings.length && <p className="rk-dna-hint mt-1">No static findings detected.</p>}
              {analysis.findings.slice(0, 20).map((finding, i) => (
                <details className="rk-finding" key={i}>
                  <summary>{finding.type} <span>· {finding.files.length} file(s)</span></summary>
                  <p>{finding.evidence} {finding.explanation}</p>
                  {finding.files.map((p) => (
                    <button type="button" className="rk-path-link" key={p} onClick={() => setSelected(p)}>{p}</button>
                  ))}
                </details>
              ))}
              {analysis.warnings.length > 0 && (
                <details className="rk-finding">
                  <summary>Analysis warnings ({analysis.warnings.length})</summary>
                  {analysis.warnings.map((w, i) => <p key={i}>{w.path} · {w.message}</p>)}
                </details>
              )}
            </div>

            {(analysis.routes.length > 0 || analysis.models.length > 0) && (
              <div>
                <h3 className="text-xs font-semibold">Routes &amp; models</h3>
                <div className="mt-1 space-y-0.5">
                  {analysis.routes.map((r, i) => (
                    <button type="button" className="rk-path-link" key={'r' + i} onClick={() => setSelected(r.file)}>{r.method} {r.path} · {r.file}</button>
                  ))}
                  {analysis.models.map((mod, i) => (
                    <button type="button" className="rk-path-link" key={'m' + i} onClick={() => setSelected(mod.file)}>Model {mod.name} · {mod.file}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </AdvancedDisclosure>

        {preview && file && state.files[file.path] && (
          <SourceDialog file={state.files[file.path]} onClose={() => setPreview(false)} />
        )}
      </div>
    </div>
  );
}

export default function RepositoryDNA() {
  const analysis = useSharedAnalysis();
  if (analysis?.status === 'ready') {
    return <DNAWorkspace key={analysis.result.fingerprint} analysis={analysis.result} onRefresh={analysis.retry} />;
  }
  return (
    <div className="rk-module-shell">
      <ModuleHeader title="Repository DNA" description="Static architecture overview and dependency graph." />
      <div className="rk-module-body">
        <div className="rk-ws-panel space-y-2">
          {analysis?.status === 'loading' ? (
            <>
              <p role="status" className="text-xs text-[var(--text-secondary)]">
                Analyzing repository · {analysis.done || 0} / {analysis.total || 0} files
              </p>
              <progress className="w-full" value={analysis.done || 0} max={analysis.total || 1} />
              <button type="button" className="rk-dna-button" onClick={analysis.cancel}>Cancel</button>
            </>
          ) : (
            <>
              <p role="status" className="text-xs text-[var(--text-secondary)]">{analysis?.message || 'Analysis paused.'}</p>
              <button type="button" className="rk-dna-button" onClick={analysis?.retry}>Refresh Analysis</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
