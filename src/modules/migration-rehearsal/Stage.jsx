import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, ViewportPortal } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { LocateFixed } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { aimCamera, boundsOf, CARD, cardHeight, isInView, routeLink } from '../../core/rehearsal/stage.js';
import StageTable from './StageTable.jsx';

const nodeTypes = { table: StageTable };
const MOVE = 520;

function Links({ links, boxes, near }) {
  return (
    <ViewportPortal>
      <svg className="rk-stage-links" width="1" height="1" aria-hidden="true">
        {links.map((link) => <path key={link.id} d={routeLink(link, boxes)} pathLength={link.state === 'added' ? 1 : undefined} data-state={link.state} data-near={near?.has(link.column) || undefined} />)}
      </svg>
    </ViewportPortal>
  );
}

function Canvas({ stage, places, near, selected, chosen, onSelect, onHover, children }) {
  const flow = useReactFlow(), isStill = useReducedMotion(), wrapper = useRef(null), hasAimed = useRef(false);
  const [isFollowing, setIsFollowing] = useState(true);
  const boxes = useMemo(() => new Map(stage.tables.map(({ uid, rows }) => [uid, { ...places[uid], height: cardHeight(rows.length), rows }])), [stage, places]);

  const aim = useCallback((duration, isNewView) => {
    const view = wrapper.current?.getBoundingClientRect();
    if (!view?.width || !boxes.size) return;
    const spots = [...(chosen.size ? chosen : stage.touched)].flatMap((uid) => boxes.get(uid) || []), isFirst = isNewView || !hasAimed.current;
    if (!spots.length && !isFirst) return;
    const whole = boundsOf([...boxes.values()]), action = spots.length ? boundsOf(spots) : whole, now = flow.getViewport(), { isWhole, ...next } = aimCamera(view, whole, action);
    if (!isFirst && !isWhole && Math.abs(next.zoom - now.zoom) < 0.01 && isInView(view, now, action)) return;
    hasAimed.current = true;
    flow.setViewport(next, { duration });
  }, [flow, boxes, stage, chosen]);

  useEffect(() => { if (isFollowing) aim(isStill ? 0 : MOVE); }, [aim, isFollowing, isStill]);
  const onResize = useEffectEvent(() => { if (isFollowing) aim(0, true); });
  useEffect(() => {
    const observer = new ResizeObserver(() => onResize());
    observer.observe(wrapper.current);
    return () => observer.disconnect();
  }, []);

  const nodes = stage.tables.map((table) => ({
    id: table.uid, type: 'table', position: places[table.uid], width: CARD.width, height: boxes.get(table.uid).height,
    className: near && !near.has(table.uid) && !table.rows.some((row) => near.has(row.uid)) ? 'is-dim' : undefined,
    data: { table, near, selected, onSelect, onHover },
  }));
  const letGo = () => setIsFollowing(false);
  return (
    <div ref={wrapper} className="rk-stage">
      <ReactFlow
        nodes={nodes}
        nodeTypes={nodeTypes}
        onPaneClick={() => onSelect(null)}
        onMoveStart={(event) => { if (event) letGo(); }}
        onInit={() => aim(0, true)}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        minZoom={0.15}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        aria-label="Table diagram"
      >
        <Background color="var(--border-subtle)" gap={18} />
        <Links links={stage.links} boxes={boxes} near={near} />
        <Controls showInteractive={false} orientation="horizontal" onZoomIn={letGo} onZoomOut={letGo} onFitView={letGo} />
      </ReactFlow>
      {!isFollowing && <button type="button" className="rk-dna-button rk-follow-film" onClick={() => setIsFollowing(true)}><LocateFixed aria-hidden="true" /> Follow the changes</button>}
      {children}
    </div>
  );
}

/** The table diagram at one moment of the film. `near` is what belongs to the thing under the mouse, `chosen` the tables of what is selected. */
export default function Stage(props) {
  return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
}
