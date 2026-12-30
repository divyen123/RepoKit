import { Background, Controls, ReactFlow } from '@xyflow/react';
import { useMemo, useState } from 'react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { autoLayoutTables } from '../../core/pgSchemaParser.js';
import TableNode from './TableNode.jsx';

const TYPES = { table: TableNode };

/** An isolated diagram. Growth Lab can read a different project or example from the current DB connection. */
export default function GrowthSnapshot({ focus }) {
  const openSuite = useOpenSuite();
  const [selected, setSelected] = useState(focus.id);
  const { tables, relations } = focus;
  const current = tables.find((t) => t.id === selected);
  const positions = useMemo(() => autoLayoutTables(tables, relations), [tables, relations]);
  const nodes = tables.map((table) => ({
    id: table.id, position: positions[table.id], type: 'table', data: { table, selected: table.id === selected },
  }));
  const edges = relations.map(({ fromTable, toTable }, i) => ({ id: String(i), source: fromTable, target: toTable }));
  return (
    <section className="flex h-full flex-col bg-[var(--bg-base)]" aria-label="Growth Lab schema">
      <header className="rk-module-header">
        <p className="min-w-0 truncate text-xs">Growth Lab · Query in <code>{focus.path}{focus.line ? `:${focus.line}` : ''}</code></p>
        <div className="flex gap-2">
          <button type="button" className="rk-dna-button" onClick={() => openSuite('growth')}>Back to Growth Lab</button>
          <button type="button" className="rk-dna-button" onClick={() => openSuite('schema')}>My DB Schema</button>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-2 lg:grid-cols-[1fr_320px] lg:grid-rows-1">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={TYPES} nodesDraggable={false} nodesConnectable={false}
          onNodeClick={(_, node) => setSelected(node.id)} fitView fitViewOptions={{ maxZoom: 1, nodes: tables.length > 4 ? [{ id: focus.id }] : undefined, padding: 0.15 }}
          proOptions={{ hideAttribution: true }}>
          <Background /><Controls showInteractive={false} />
        </ReactFlow>
        <aside className="rk-scroll space-y-3 overflow-auto border-l border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs [overflow-wrap:anywhere]">
          <h2 className="font-mono-code text-base font-semibold">{current.id}</h2>
          <p>Read-only snapshot from Growth Lab. Select a table to inspect its keys.</p>
          <code>{current.path}{current.line ? `:${current.line}` : ''}</code>
          <h3 className="font-semibold">Indexes</h3>
          {current.indexes.map((index, i) => <p key={i}>{index.primary ? 'Primary key' : index.unique ? 'Unique' : 'Index'} · <code>{index.columns.join(', ')}</code></p>)}
          {!current.indexes.length && <p>No indexes detected.</p>}
          <h3 className="font-semibold">References</h3>
          {current.foreignKeys.map((key, i) => <p key={i}><code>{key.columns.join(', ')} → {key.to}{key.toColumns?.length ? ` (${key.toColumns.join(', ')})` : ''}</code></p>)}
          {!current.foreignKeys.length && <p>No outgoing references detected.</p>}
        </aside>
      </div>
    </section>
  );
}
