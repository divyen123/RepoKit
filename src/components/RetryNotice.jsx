/** Something did not reach the server, or did not come back from it. Stays until it works. */
export default function RetryNotice({ children, button, isBusy = false, onRetry, className = '' }) {
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-3 py-2 text-xs text-[var(--err-text)] ${className}`}>
      <p className="min-w-0 flex-[1_1_14rem] break-words">{children}</p>
      <button type="button" onClick={onRetry} disabled={isBusy} className="rk-dna-button shrink-0 text-[var(--text-primary)]">{button}</button>
    </div>
  );
}
