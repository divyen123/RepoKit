import { Link2, Pin } from 'lucide-react';
import { useFollow } from '../context/FollowContext.js';

/** Follows one column, env key or prompt in every suite, or stops following it. */
export default function PinButton({ target, className = '', children }) {
  const { relation, toggle } = useFollow();
  const isPinned = relation(target) === 'pinned';
  const label = isPinned ? `Stop following ${target.name}` : `Follow ${target.name} in every suite`;
  return (
    <button
      type="button"
      aria-pressed={isPinned}
      aria-label={children ? undefined : label}
      title={label}
      onClick={(event) => { event.stopPropagation(); toggle(target); }}
      className={children ? `rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap ${className}` : `shrink-0 rounded p-1 hover:bg-[var(--bg-hover)] hover:text-[var(--accent-text)] ${isPinned ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'} ${className}`}
    >
      <Pin className="h-3.5 w-3.5" fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" />
      {children}
    </button>
  );
}

/** Marks something the same code uses, so it is never told apart by colour alone. */
export function RelatedMark({ target }) {
  const { pin, relation } = useFollow();
  if (relation(target) !== 'related') return null;
  const text = `Used by the same code as ${pin.name}`;
  return <span title={text} className="inline-flex shrink-0 text-[var(--accent-text)]"><Link2 className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">{text}</span></span>;
}
