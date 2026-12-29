import { FolderInput } from 'lucide-react';

/** `forPages`: a module of the Frontend side is open, which shows a page of the folder. */
export default function DropOverlay({ active, forPages }) {
  if (!active) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-6 backdrop-blur-sm"
    >
      <div className="rk-drop-card flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-card)] px-10 py-9 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <FolderInput className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
          {forPages ? 'Drop a folder, a .zip or a page to open it' : 'Drop your project folder to inspect locally'}
        </p>
        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          {forPages ? 'Files stay in your browser. You choose whether to run the app.' : (
            <>
              Ignored directories like{' '}
              <code className="font-mono-code text-[var(--text-primary)]">node_modules</code> and{' '}
              <code className="font-mono-code text-[var(--text-primary)]">.git</code> are skipped before
              reading. Everything stays in memory.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
