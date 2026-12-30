import { Handle, Position } from '@xyflow/react';
import { KeyRound, Link2 } from 'lucide-react';
import ImpactLink from '../../components/ImpactLink.jsx';
import PinButton, { RelatedMark } from '../../components/PinButton.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { columnTarget } from '../../core/pin.js';
import RenameLink from './RenameLink.jsx';

export default function TableNode({ data }) {
  const { table, selected, highlighted, dimmed, onShowColumn } = data;
  const { relation } = useFollow();
  return (
    <div
      aria-label={`Table ${table.id} with ${table.columns.length} columns`}
      style={{
        width: 256,
        opacity: dimmed ? 0.38 : 1,
        borderColor: selected ? 'var(--accent)' : highlighted ? 'var(--info-text)' : 'var(--border-strong)',
        boxShadow: selected
          ? '0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent), 0 10px 24px -10px rgb(0 0 0 / 35%)'
          : '0 8px 20px -12px rgb(0 0 0 / 32%)',
      }}
      className="cursor-grab overflow-hidden rounded-xl border bg-[var(--bg-card)] text-left active:cursor-grabbing"
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: 'var(--accent)', width: 8, height: 8, border: '1.5px solid var(--bg-card)' }}
      />
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
        <span className="truncate font-mono-code text-xs font-semibold text-[var(--text-primary)]">{table.name}</span>
        <span className="shrink-0 rounded bg-[var(--bg-card)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
          {table.schema}
        </span>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {table.columns.map((col) => {
          const target = columnTarget(table, col), related = relation(target);
          return (
          <li key={col.name} className={`group relative flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] ${related ? `rk-follow is-${related}` : ''}`}>
            <span className="flex min-w-0 items-center gap-1.5 font-mono-code text-[var(--text-primary)]">
              {col.primaryKey ? (
                <KeyRound className="h-3 w-3 shrink-0 text-[var(--warn-text)]" aria-label="Primary key" />
              ) : col.foreignKey ? (
                <Link2 className="h-3 w-3 shrink-0 text-[var(--info-text)]" aria-label="Foreign key" />
              ) : (
                <span className="inline-block h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{col.name}</span>
              <RelatedMark target={target} />
            </span>
            <span className="shrink-0 font-mono-code text-[10px] text-[var(--text-muted)]">
              {col.type}
              {col.nullable ? '?' : ''}
            </span>
            {onShowColumn && <span className={`nodrag nopan absolute right-1.5 flex items-center bg-[var(--bg-card)] ${related === 'pinned' ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
              <PinButton target={target} />
              <RenameLink table={table} column={col} onRehearse={data.onRehearse} />
              <ImpactLink name={target.name} onClick={(e) => { e.stopPropagation(); onShowColumn(table, col); }} />
            </span>}
          </li>
          );
        })}
      </ul>
      <Handle
        type="source"
        position={Position.Right}
        style={{ background: 'var(--info-text)', width: 8, height: 8, border: '1.5px solid var(--bg-card)' }}
      />
    </div>
  );
}
