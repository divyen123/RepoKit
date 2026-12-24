import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, Scan } from 'lucide-react';
import { buildImpactGraph } from '../core/impact/graph.js';

const COLORS = { Critical: '#d45c65', High: '#df9253', Medium: '#6383df', Low: '#54a777' };

export default function ImpactGraph({ findings, selected, onSelect }) {
  const [expanded, setExpanded] = useState([]);
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const viewport = useRef(null), drag = useRef(null);
  const graph = useMemo(() => buildImpactGraph(findings, expanded, selected), [findings, expanded, selected]);
  const nodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const path = findings.find((f) => f.path === selected)?.impactPath || [];
  const pathEdges = new Set(path.slice(1).map((p, i) => graph.keys.get(path[i]) + '\0' + graph.keys.get(p)));
  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const scale = Math.min(1, Math.max(.08, Math.min((el.clientWidth - 16) / graph.width, (el.clientHeight - 16) / graph.height)));
    setTransform({ scale, x: (el.clientWidth - graph.width * scale) / 2, y: (el.clientHeight - graph.height * scale) / 2 });
  }, [graph.width, graph.height]);
  useEffect(() => {
    fit();
    const observer = new ResizeObserver(fit);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [fit]);
  function zoom(factor) {
    const el = viewport.current;
    if (!el) return;
    setTransform((t) => {
      const scale = Math.min(2.5, Math.max(.08, t.scale * factor));
      const x = el.clientWidth / 2, y = el.clientHeight / 2;
      return { scale, x: x - (x - t.x) * scale / t.scale, y: y - (y - t.y) * scale / t.scale };
    });
  }
  function start(event) {
    if (event.button !== 0 || event.target.closest('button')) return;
    drag.current = { x: event.clientX, y: event.clientY, tx: transform.x, ty: transform.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event) {
    const d = drag.current;
    if (d) setTransform((t) => ({ ...t, x: d.tx + event.clientX - d.x, y: d.ty + event.clientY - d.y }));
  }
  return <section className="rk-dna-card" aria-label="Impact graph">
    <div className="rk-dna-toolbar"><h2>Impact paths</h2><div className="rk-dna-actions">
      <button className="rk-dna-button" aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}><Minus size={15} /></button>
      <button className="rk-dna-button" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus size={15} /></button>
      <button className="rk-dna-button" aria-label="Fit graph" onClick={fit}><Scan size={15} /></button>
      <button className="rk-dna-button" aria-label="Reset graph" onClick={() => { setExpanded([]); fit(); }}><RotateCcw size={15} /></button>
    </div></div>
    {expanded.length > 0 && <div className="rk-dna-actions">{expanded.map((folder) =>
      <button className="rk-dna-button" key={folder} onClick={() => setExpanded((old) => old.filter((f) => f !== folder))}>Collapse {folder}</button>)}</div>}
    <div className="rk-graph-viewport" ref={viewport} onPointerDown={start} onPointerMove={move}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div className="rk-graph-plane" style={{ width: graph.width, height: graph.height,
        transform: 'translate(' + transform.x + 'px,' + transform.y + 'px) scale(' + transform.scale + ')' }}>
        <svg className="rk-graph-edges" width={graph.width} height={graph.height} aria-hidden="true">
          <defs><marker id="impact-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
            <path d="M0 0 L6 3 L0 6 Z" fill="context-stroke" />
          </marker></defs>
          {graph.edges.map((edge) => {
            const a = nodes.get(edge.from), b = nodes.get(edge.to);
            const active = pathEdges.has(edge.from + '\0' + edge.to);
            const dx = b.x - a.x, dy = b.y - a.y;
            const ratio = Math.min(dx ? 95 / Math.abs(dx) : Infinity, dy ? 32 / Math.abs(dy) : Infinity);
            return <path key={edge.from + ':' + edge.to} d={'M ' + (a.x + 95 + dx * ratio) + ' ' + (a.y + 32 + dy * ratio) +
              ' L ' + (b.x + 95 - dx * ratio) + ' ' + (b.y + 32 - dy * ratio)} stroke={active ? 'var(--accent)' : 'var(--text-muted)'}
              strokeWidth={active ? 4 : 2} strokeDasharray={edge.inferred ? '5 4' : undefined} fill="none" markerEnd="url(#impact-arrow)" />;
          })}
        </svg>
        {graph.nodes.map((node) => <button key={node.id} className="rk-graph-node" title={node.label}
          aria-pressed={node.group ? undefined : graph.selectedId === node.id}
          style={{ left: node.x, top: node.y, borderColor: node.target ? 'var(--accent)' : COLORS[node.priority],
            boxShadow: graph.selectedId === node.id ? '0 0 0 2px var(--accent)' : undefined }}
          onClick={() => node.group ? setExpanded((old) => [...old, node.label]) : onSelect(node.id.slice(5))}>
          <span className="rk-node-title">{node.group ? node.label : node.label.split('/').pop()}</span>
          <span className="rk-node-meta">{node.group ? 'Expand · ' + node.count + ' files' : node.target ? 'Target' : node.screen ? 'Screen · ' + node.priority : node.priority}</span>
        </button>)}
      </div>
    </div>
    <p className="rk-dna-hint">Paths run from the target toward potential dependents. Dashed links indicate related tests. Drag to pan. Select a node or use the findings list below.</p>
    {graph.hidden > 0 && <p className="rk-dna-hint">{graph.hidden} graph nodes are outside the display limit. All findings remain in the list.</p>}
  </section>;
}
