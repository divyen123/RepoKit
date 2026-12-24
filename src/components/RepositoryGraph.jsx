import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Maximize2, Minimize2, Minus, Plus, RotateCcw, Scan, Search } from 'lucide-react';
import { useFollow } from '../context/FollowContext.js';
import { copyToClipboard } from '../core/download.js';
import { FOOTPRINT_STYLES, footprintBoxes } from '../core/handoff/footprint.js';
import { SCOPE_LEVELS } from '../core/handoff/scope.js';
import { buildGraph, buildMermaidDiagram, computeBlastRadius, edgePath, findCycleSets, GRAPH_COLORS } from '../core/repository/graph.js';

const MODES = [['folders', 'Folders'], ['architecture', 'Layers'], ['files', 'Files'], ['packages', 'Packages']];
const LENSES = [['default', 'Layers'], ['heatmap', 'Heatmap'], ['cycles', 'Cycles']];
const FOOTPRINT_LENS = ['footprint', 'Footprint'];
const NO_PINS = [];

function heatColor(ratio) {
  if (ratio >= 0.75) return 'var(--budget-red)';
  if (ratio >= 0.4) return 'var(--budget-orange)';
  if (ratio > 0) return 'var(--budget-yellow)';
  return 'var(--border-subtle)';
}

/** What the footprint shows: the summary, and anything that did not fit. */
function FootprintBar({ footprint, graph, text, warning }) {
  const isOut = (entry) => !graph.fileKeys.get(entry.path)?.startsWith('file:');
  const lost = footprint.filter((entry) => entry.changed && isOut(entry)).length;
  const idle = footprint.filter((entry) => !entry.changed && isOut(entry)).length;
  return (
    <div className="space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 text-xs">
      {warning && <p role="alert" className="text-[var(--warn-text)]">{warning}</p>}
      <p role="status" className="font-medium">{text}</p>
      {lost > 0 && <p className="text-[var(--warn-text)]">{lost.toLocaleString()} changed {lost === 1 ? 'file doesn’t' : 'files don’t'} fit on the map. Raise the node limit under View Details &amp; Options, or see the full list in Scope Check.</p>}
      {idle > 0 && <p className="text-[var(--text-muted)]">{idle.toLocaleString()} more {idle === 1 ? 'file' : 'files'} in the plan, without a box of {idle === 1 ? 'its' : 'their'} own.</p>}
    </div>
  );
}

function FootprintLegend({ footprint }) {
  const hasChanges = footprint.some((entry) => entry.changed);
  const listed = footprint.filter((entry) => entry.changed || !hasChanges);
  return (
    <div className="rk-legend">
      {SCOPE_LEVELS.map(({ id, label }) => {
        const total = listed.filter((entry) => entry.level === id).length;
        return total > 0 && <span key={id}><i style={{ background: FOOTPRINT_STYLES[id].color }} />{label} ({total.toLocaleString()})</span>;
      })}
      {listed.length < footprint.length && <span><i className="rk-legend-dashed" />Not changed ({(footprint.length - listed.length).toLocaleString()})</span>}
    </div>
  );
}

export default function RepositoryGraph({ analysis, selected, onSelect, focusRequest, nodeLimit = 80, onSendCycle, footprint = null, footprintText = '', footprintWarning = '' }) {
  const [mode, setMode] = useState('folders');
  const [chosenLens, setLens] = useState('default');
  // The footprint goes away with its starting point.
  const lens = chosenLens === 'footprint' && !footprint ? 'default' : chosenLens;
  const isFootprint = lens === 'footprint';
  const [activeCycleIdx, setActiveCycleIdx] = useState(0);
  const [mermaidCopied, setMermaidCopied] = useState(false);
  const [expanded, setExpanded] = useState([]);
  const [focus, setFocus] = useState('');
  const [full, setFull] = useState(false);
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [activeNode, setActiveNode] = useState(null);
  const [query, setQuery] = useState('');
  const viewport = useRef(null);
  const drag = useRef(null);
  const pinned = useMemo(() => (isFootprint ? footprintBoxes(footprint, nodeLimit) : NO_PINS), [isFootprint, footprint, nodeLimit]);
  const marks = useMemo(() => (isFootprint ? new Map(footprint.map((entry) => [`file:${entry.path}`, entry])) : null), [isFootprint, footprint]);
  const hasChanges = Boolean(isFootprint && footprint.some((entry) => entry.changed));
  const stands = (id) => Boolean(marks?.has(id) && (marks.get(id).changed || !hasChanges));
  const graph = useMemo(() => buildGraph(analysis, mode, expanded, nodeLimit, focus, pinned), [analysis, mode, expanded, nodeLimit, focus, pinned]);
  const blast = useMemo(() => computeBlastRadius(analysis, graph), [analysis, graph]);
  const cycles = useMemo(() => findCycleSets(analysis, graph), [analysis, graph]);
  const activeCycle = cycles.length ? cycles[Math.min(activeCycleIdx, cycles.length - 1)] : null;
  const graphNodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const highlighted = (activeNode?.selection === selected ? activeNode.id : '') || graph.fileKeys.get(selected) || '';
  const { pin, files: followed } = useFollow();
  const uses = useMemo(() => {
    const counts = new Map();
    for (const path of followed.keys()) {
      const id = graph.fileKeys.get(path);
      if (id) counts.set(id, (counts.get(id) || 0) + 1);
    }
    return counts;
  }, [followed, graph]);
  const matches = query.trim() ? graph.nodes.filter((n) => n.label.toLowerCase().includes(query.toLowerCase().trim())).slice(0, 12) : [];

  async function handleCopyMermaid() {
    const diagram = buildMermaidDiagram(graph, mode, marks);
    const res = await copyToClipboard(`\`\`\`mermaid\n${diagram}\n\`\`\``);
    if (res.ok) {
      setMermaidCopied(true);
      setTimeout(() => setMermaidCopied(false), 1800);
    }
  }

  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const scale = Math.min(1, Math.max(0.08, Math.min((el.clientWidth - 16) / graph.width, (el.clientHeight - 16) / graph.height)));
    setTransform({ scale, x: (el.clientWidth - graph.width * scale) / 2, y: (el.clientHeight - graph.height * scale) / 2 });
  }, [graph.width, graph.height]);

  useEffect(() => {
    fit();
    const observer = new ResizeObserver(fit);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [fit]);

  useEffect(() => {
    if (focusRequest) {
      const frame = requestAnimationFrame(() => {
        if (focusRequest.lens) setLens(focusRequest.lens);
        setFocus(focusRequest.path);
        setActiveNode(null);
        setExpanded([]);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [focusRequest]);

  useEffect(() => {
    if (!full) return;
    const close = (event) => { if (event.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [full]);

  function zoom(factor) {
    const el = viewport.current;
    if (!el) return;
    setTransform((t) => {
      const scale = Math.min(2.5, Math.max(0.08, t.scale * factor));
      const cx = el.clientWidth / 2, cy = el.clientHeight / 2;
      return { scale, x: cx - (cx - t.x) * scale / t.scale, y: cy - (cy - t.y) * scale / t.scale };
    });
  }
  function startPan(event) {
    if (event.target.closest('button') || event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, tx: transform.x, ty: transform.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePan(event) {
    if (!drag.current) return;
    const d = drag.current;
    setTransform((t) => ({ ...t, x: d.tx + event.clientX - d.x, y: d.ty + event.clientY - d.y }));
  }
  function choose(node) {
    if (node.group) {
      setExpanded((old) => [...old, node.id]);
      setFocus('');
      setActiveNode(null);
    } else if (node.id.startsWith('file:')) {
      setActiveNode(null);
      onSelect(node.id.slice(5));
    } else {
      setActiveNode({ id: node.id, selection: selected });
    }
  }
  function reset() {
    setExpanded([]); setFocus(''); setActiveNode(null); fit();
  }

  return (
    <section className={'rk-dna-card rk-graph ' + (full ? 'rk-graph-full' : '')} aria-label="Architecture graph">
      <div className="rk-dna-toolbar">
        <div className="rk-dna-segment" role="group" aria-label="Graph mode">
          {MODES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => { setMode(id); setExpanded([]); setFocus(''); setActiveNode(null); }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="rk-dna-actions">
          <div className="rk-dna-segment" role="group" aria-label="Graph lens">
            {(footprint ? [...LENSES, FOOTPRINT_LENS] : LENSES).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={lens === id}
                onClick={() => setLens(id)}
              >
                {label}{id === 'cycles' && cycles.length > 0 ? ` (${cycles.length})` : ''}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="rk-dna-button inline-flex items-center gap-1"
            title="Copy graph as Mermaid diagram"
            onClick={handleCopyMermaid}
          >
            {mermaidCopied ? <Check size={13} className="text-[var(--ok-text)]" /> : <Copy size={13} />}
            <span>{mermaidCopied ? 'Copied' : 'Mermaid'}</span>
          </button>
          <button type="button" className="rk-dna-button" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}><Minus size={14} /></button>
          <button type="button" className="rk-dna-button" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus size={14} /></button>
          <button type="button" className="rk-dna-button" title="Fit to view" aria-label="Fit graph to view" onClick={fit}><Scan size={14} /></button>
          <button type="button" className="rk-dna-button" title="Reset view" aria-label="Reset graph layout" onClick={reset}><RotateCcw size={14} /></button>
          <button
            type="button"
            className="rk-dna-button"
            title={full ? 'Exit fullscreen' : 'Fullscreen'}
            aria-label={full ? 'Exit fullscreen' : 'Fullscreen graph'}
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      <label className="rk-dna-search">
        <Search size={14} aria-hidden="true" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find node in graph…" aria-label="Find graph node" />
      </label>
      {query && (
        <div className="rk-graph-results">
          {matches.map((node) => (
            <button type="button" className="rk-dna-button" key={node.id} onClick={() => { choose(node); setQuery(''); }}>
              {node.label}
            </button>
          ))}
          {!matches.length && <span className="rk-dna-hint">No visible nodes match.</span>}
        </div>
      )}
      {lens === 'cycles' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 text-xs">
          {cycles.length === 0 ? (
            <span className="text-[var(--ok-text)]">No circular imports detected in this repository.</span>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                {cycles.map((c, idx) => (
                  <button
                    key={c.index}
                    type="button"
                    aria-pressed={idx === Math.min(activeCycleIdx, cycles.length - 1)}
                    onClick={() => setActiveCycleIdx(idx)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      idx === Math.min(activeCycleIdx, cycles.length - 1)
                        ? 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Cycle {idx + 1} ({c.files.length})
                  </button>
                ))}
              </div>
              {activeCycle && onSendCycle && (
                <button
                  type="button"
                  className="rk-dna-button"
                  onClick={() => onSendCycle(activeCycle)}
                >
                  Send cycle to Handoff
                </button>
              )}
            </>
          )}
        </div>
      )}

      {isFootprint && <FootprintBar footprint={footprint} graph={graph} text={footprintText} warning={footprintWarning} />}

      {expanded.length > 0 && (
        <div className="rk-graph-results">
          {expanded.map((id) => (
            <button type="button" className="rk-dna-button" key={id} onClick={() => setExpanded((old) => old.filter((item) => item !== id))}>
              Collapse {id.slice(6)}
            </button>
          ))}
        </div>
      )}

      <div
        ref={viewport}
        className="rk-graph-viewport"
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <div
          className="rk-graph-plane"
          style={{ width: graph.width, height: graph.height, transform: `translate(${transform.x}px,${transform.y}px) scale(${transform.scale})` }}
        >
          <svg width={graph.width} height={graph.height} className="rk-graph-edges" aria-hidden="true">
            <defs>
              <marker id="rk-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
                <path d="M0 0 L6 3 L0 6 Z" fill="context-stroke" />
              </marker>
            </defs>
            {graph.edges.map((edge) => {
              const a = graphNodes.get(edge.from), b = graphNodes.get(edge.to);
              if (!a || !b) return null;
              const incoming = edge.to === highlighted, outgoing = edge.from === highlighted;
              const inCycle = lens === 'cycles' && activeCycle && activeCycle.nodeIds.has(edge.from) && activeCycle.nodeIds.has(edge.to);
              const inFootprint = stands(edge.from) && stands(edge.to);
              const footprintOpacity = incoming || outgoing ? 1 : inFootprint ? 0.9 : 0.15;
              return (
                <path
                  key={`${edge.from}:${edge.to}`}
                  d={edgePath(a, b)}
                  stroke={inCycle ? 'var(--budget-red)' : incoming ? '#54a777' : outgoing ? '#6383df' : inFootprint ? 'var(--text-primary)' : 'var(--text-muted)'}
                  opacity={isFootprint ? footprintOpacity : lens === 'cycles' && activeCycle ? (inCycle ? 1 : 0.12) : highlighted ? (incoming || outgoing ? 1 : 0.18) : 0.55}
                  strokeWidth={inCycle || incoming || outgoing ? 3 : inFootprint ? 2.5 : 1.5}
                  fill="none"
                  markerEnd="url(#rk-arrow)"
                />
              );
            })}
          </svg>
          {graph.nodes.map((node) => {
            const radiusCount = blast.counts.get(node.id) || 0;
            const ratio = blast.max > 0 ? radiusCount / blast.max : 0;
            const isCycleNode = lens === 'cycles' && activeCycle && activeCycle.nodeIds.has(node.id);
            const mark = marks?.get(node.id);
            const borderColor = lens === 'heatmap'
              ? heatColor(ratio)
              : isCycleNode
                ? 'var(--budget-red)'
                : mark ? FOOTPRINT_STYLES[mark.level].color : GRAPH_COLORS[node.type];
            const opacity = (lens === 'cycles' && activeCycle && !isCycleNode) ? 0.3 : isFootprint && !mark ? 0.5 : 1;
            const used = uses.get(node.id) || 0;
            const usedText = !used ? '' : node.group || node.count > 1 ? ` · ${used} use${used === 1 ? 's' : ''} it` : ' · uses it';
            const metaText = lens === 'heatmap'
              ? `${radiusCount} downstream dep${radiusCount === 1 ? '' : 's'}`
              : mark ? mark.label : node.group ? `Expand · ${node.count} file${node.count === 1 ? '' : 's'}` : node.type;
            return (
              <button
                key={node.id}
                type="button"
                className={`rk-graph-node ${mark ? (mark.changed ? 'is-changed' : 'is-unchanged') : ''} ${used ? 'is-followed' : ''}`}
                style={{
                  left: node.x,
                  top: node.y,
                  borderColor,
                  opacity,
                  boxShadow: highlighted === node.id ? '0 0 0 2px var(--accent)' : undefined,
                }}
                title={mark ? `${mark.path}\n${mark.note}. ${mark.reason}` : node.group ? 'Expand ' + node.label : node.label}
                onClick={() => choose(node)}
              >
                <span className="rk-node-title">{node.label}</span>
                <span className="rk-node-meta">{metaText}{usedText}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rk-graph-footer">
        {isFootprint ? <FootprintLegend footprint={footprint} /> : lens === 'heatmap' ? (
          <div className="rk-legend">
            <span><i style={{ background: 'var(--border-subtle)' }} />0 deps</span>
            <span><i style={{ background: 'var(--budget-yellow)' }} />Low impact</span>
            <span><i style={{ background: 'var(--budget-orange)' }} />Moderate</span>
            <span><i style={{ background: 'var(--budget-red)' }} />High blast radius (max {blast.max})</span>
          </div>
        ) : (
          <div className="rk-legend">
            {Object.entries(GRAPH_COLORS).map(([type, color]) => (
              <span key={type}><i style={{ background: color }} />{type}</span>
            ))}
          </div>
        )}
        {uses.size > 0 && <span className="rk-legend"><span><i className="rk-legend-followed" />Uses {pin.name} ({followed.size})</span></span>}
        {graph.hiddenEdges > 0 && <span>{graph.hiddenEdges} edges hidden by display limit</span>}
      </div>
    </section>
  );
}
