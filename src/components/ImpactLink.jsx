import { Workflow } from 'lucide-react';

/** Opens the impact map for one database column, env key or prompt. */
export default function ImpactLink({ name, onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`See what uses ${name}`}
      title={`See what uses ${name}`}
      className={`shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-text)] ${className}`}
    >
      <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
