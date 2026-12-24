import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef } from 'react';

export default function RedactionPreviewDialog({ open, changes = [], totalCount = 0, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      closedby="any"
      onClose={onClose}
      aria-labelledby="rk-redaction-preview-title"
      className="rk-handoff-dialog"
      style={{ width: 'min(760px, 94vw)' }}
    >
      <div className="rk-dna-toolbar mb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--ok-text)]" aria-hidden="true" />
          <h1 id="rk-redaction-preview-title" className="text-sm font-semibold">
            Redaction Diff Preview ({totalCount} item{totalCount === 1 ? '' : 's'})
          </h1>
        </div>
        <button type="button" className="rk-dna-button" aria-label="Close redaction preview" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <p className="mb-3 text-xs text-[var(--text-muted)]">
        Secrets are partially masked even in this preview so screenshots never expose raw credentials.
      </p>

      {changes.length === 0 ? (
        <p className="rk-dna-hint py-4">No secret patterns were redacted in the current output.</p>
      ) : (
        <div className="rk-scroll max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {changes.map((item, idx) => (
            <div key={`${item.path}-${item.line}-${idx}`} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2.5 text-xs">
              <div className="mb-1.5 flex items-center justify-between gap-2 font-mono-code text-[11px] text-[var(--text-muted)]">
                <span className="truncate">{item.path || 'draft'}</span>
                <span className="shrink-0">Line {item.line}</span>
              </div>
              <div className="space-y-1 font-mono-code text-[11px]">
                <div className="overflow-x-auto rounded bg-[var(--err-bg)] px-2 py-1 text-[var(--err-text)]">
                  - {item.before}
                </div>
                <div className="overflow-x-auto rounded bg-[var(--ok-bg)] px-2 py-1 text-[var(--ok-text)]">
                  + {item.after}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </dialog>
  );
}
