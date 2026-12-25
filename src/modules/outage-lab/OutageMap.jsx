import { Background, Controls, getBezierPath, Position, ReactFlow, useReactFlow, ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { layoutMap, relatedTo } from '../../core/outage/layout.js';
import { PartNode, RoutesNode, ScreenNode } from './OutageNodes.jsx';

const nodeTypes = { part: PartNode, routes: RoutesNode, screen: ScreenNode };
const edgeTypes = { wire: Wire };
// Free space around the map, with more of it at the bottom for the zoom buttons.
const ROOM = 24, ROOM_BELOW = 56, READABLE = 0.6;
const FIT = { padding: { x: `${ROOM}px`, top: `${ROOM}px`, bottom: `${ROOM_BELOW}px` }, maxZoom: 1.1 };

/** A connection. When a part goes off, the failure runs along its lines once. */
function Wire({ sourceX, sourceY, targetX, targetY, data }) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition: Position.Right, targetX, targetY, targetPosition: Position.Left });
  return (
    <g className="rk-wire" data-state={data.state || 'on'} data-dim={data.isDim}>
      <path className="rk-wire-line" d={path} />
      {data.isPulsing && <path className="rk-wire-pulse" d={path} pathLength="1" />}
    </g>
  );
}

function Canvas({ map, groups, state, off, travel, open, onlyBroken, isNarrow, selected, previews, onToggle, onSelect, onOpen }) {
  const flow = useReactFlow(), wrapper = useRef(null);
  const atRoutes = travel?.step === 1 ? travel.before : state, atScreens = travel ? travel.before : state;
  const { nodes, wires } = useMemo(() => layoutMap(map, { state: atRoutes, off, open, onlyBroken, isNarrow }), [map, atRoutes, off, open, onlyBroken, isNarrow]);

  // What belongs to the selected node stays bright.
  const near = useMemo(() => (nodes.some(({ id }) => id === selected) ? relatedTo(map, groups, selected) : null), [selected, nodes, groups, map]);

  const flowNodes = nodes.map(({ id, type, x, y, width, height, item }) => ({
    id, type, width, height, position: { x, y }, className: near && !near.has(id) ? 'is-dim' : undefined,
    data: {
      isSelected: selected === id, onSelect: () => onSelect(selected === id ? null : id),
      ...(type === 'part' ? { part: item, isOff: off.includes(id), preview: previews.get(id), onToggle: () => onToggle(id) }
        : type === 'routes' ? { group: item, states: atRoutes.routes, isOpen: open.includes(id), onOpen: () => onOpen(id) }
          : { screen: item, state: atScreens.screens.get(id).state, isAnyOff: off.length > 0 }),
    },
  }));
  const reached = new Set(wires.filter((wire) => wire.from === travel?.part).map((wire) => wire.to));
  const isPulsing = ({ from, to, state: wireState }) => travel && wireState && (from === travel.part ? travel.step === (state.screens.has(to) ? 2 : 1) : travel.step === 2 && reached.has(from));
  const edges = wires.map(({ id, from, to, state: wireState }) => ({
    id, source: from, target: to, type: 'wire',
    data: { state: wireState, isPulsing: isPulsing({ from, to, state: wireState }), isDim: near ? !(near.has(from) && near.has(to)) : off.length > 0 && !wireState },
  }));

  /** Shows the whole map, or its top when a long one would get too small to read. */
  const latest = useRef(nodes);
  useEffect(() => { latest.current = nodes; }, [nodes]);
  const showMap = useCallback((duration = 0) => {
    const { width, height } = wrapper.current.getBoundingClientRect();
    const right = Math.max(...latest.current.map((node) => node.x + node.width)), bottom = Math.max(...latest.current.map((node) => node.y + node.height));
    const zoom = Math.max(READABLE, Math.min(FIT.maxZoom, (width - 2 * ROOM) / right, (height - ROOM - ROOM_BELOW) / bottom));
    flow.setViewport({ x: Math.max(ROOM, (width - right * zoom) / 2), y: Math.max(ROOM, (height + ROOM - ROOM_BELOW - bottom * zoom) / 2), zoom }, { duration });
  }, [flow]);
  const isReady = useRef(false);
  useEffect(() => { if (isReady.current) showMap(250); }, [onlyBroken, isNarrow, showMap]);

  /** Moves the map when a node is chosen in the panel or reached with the keyboard while it is outside the view. */
  const reveal = useCallback((id) => {
    const node = latest.current.find((other) => other.id === id), frame = wrapper.current?.getBoundingClientRect();
    if (!node || !frame) return;
    const { x, y, zoom } = flow.getViewport(), left = node.x * zoom + x, top = node.y * zoom + y;
    if (left >= 0 && top >= 0 && left + node.width * zoom <= frame.width && top + node.height * zoom <= frame.height) return;
    flow.setCenter(node.x + node.width / 2, node.y + node.height / 2, { zoom, duration: 250 });
  }, [flow]);
  useEffect(() => { if (selected && isReady.current) reveal(selected); }, [selected, reveal]);

  return (
    <div ref={wrapper} className="rk-outage-canvas" data-narrow={isNarrow} onFocus={(event) => { if (event.target.matches(':focus-visible')) reveal(event.target.closest('.react-flow__node')?.dataset.id); }}>
      <ReactFlow
        nodes={flowNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onPaneClick={() => onSelect(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        onInit={() => { isReady.current = true; showMap(); }}
        minZoom={0.15}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        aria-label="Outage map"
      >
        <Background color="var(--border-subtle)" gap={18} />
        <Controls showInteractive={false} fitViewOptions={FIT} orientation="horizontal" />
      </ReactFlow>
    </div>
  );
}

export default function OutageMap(props) {
  return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
}
