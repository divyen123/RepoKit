import { PencilLine } from 'lucide-react';

export default function RenameLink({ table, column, onRehearse }) {
  const label = `Rehearse renaming ${table.name}.${column.name}`;
  return (
    <button type="button" aria-label={label} title={label}
      className="shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-text)]"
      onClick={(event) => { event.stopPropagation(); onRehearse(table, column); }}>
      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
