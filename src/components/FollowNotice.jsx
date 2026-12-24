import { Upload } from 'lucide-react';

/** The followed thing is not in what this suite shows, often because the demo is still loaded. */
export default function FollowNotice({ name, where, onImport }) {
  return (
    <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
      <span><code className="font-mono-code text-[var(--text-primary)]">{name}</code>, which you’re following, isn’t in {where}.</span>
      {onImport && (
        <button type="button" className="rk-dna-button inline-flex items-center gap-1.5" onClick={onImport}>
          <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Import from Hub
        </button>
      )}
    </p>
  );
}
