import { Loader2, ShieldCheck } from 'lucide-react';
import { formatTokenCount } from '../core/tokenEstimator.js';

export default function StatusBar({
  repoName,
  eligibleCount,
  analysis,
  activeTab,
  selectedCount,
  tokenCount,
  isExactMode,
  flaggedCount,
  onShowFlagged,
}) {
  const showTokens = activeTab === 'packer';
  return (
    <footer className="rk-status-bar" aria-label="Workspace status">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="rk-status-item">
          <strong className="font-mono-code font-medium text-[var(--text-primary)]">{repoName}</strong>
        </span>
        <span className="rk-status-sep" aria-hidden="true">·</span>
        <span className="rk-status-item rk-nums">
          {analysis.status === 'loading' ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
              <span>Analyzing {analysis.done || 0}/{analysis.total || eligibleCount}</span>
            </>
          ) : analysis.status === 'ready' ? (
            <span>{analysis.result.metrics.files} eligible files</span>
          ) : (
            <span>{eligibleCount} files loaded</span>
          )}
        </span>
        {showTokens && (
          <>
            <span className="rk-status-sep" aria-hidden="true">·</span>
            <span className="rk-status-item rk-nums">
              {selectedCount} selected · {isExactMode ? '' : '~'}{formatTokenCount(tokenCount)} tok
            </span>
          </>
        )}
        {flaggedCount > 0 && (
          <>
            <span className="rk-status-sep" aria-hidden="true">·</span>
            <button type="button" className="rk-status-item font-medium text-[var(--warn-text)] hover:underline" title="Files with possible secrets, or secret files such as .env" onClick={onShowFlagged}>
              {flaggedCount} flagged
            </button>
          </>
        )}
      </div>
      <div className="hidden items-center gap-1.5 sm:flex">
        <ShieldCheck className="h-3 w-3 text-[var(--ok-text)]" aria-hidden="true" />
        <span>Local · In-memory</span>
      </div>
    </footer>
  );
}
