import { ChevronDown, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { formatTokenCount } from '../core/tokenEstimator.js';
import { BUDGET_PRESETS } from '../data/presets.js';
import GlideSelect from './GlideSelect.jsx';

function getBudgetTone(percent) {
  if (percent >= 100) return 'red';
  if (percent >= 75) return 'orange';
  if (percent >= 50) return 'yellow';
  return 'green';
}

function getFileTone(relativePercent) {
  if (relativePercent >= 85) return 'red';
  if (relativePercent >= 60) return 'orange';
  if (relativePercent >= 40) return 'yellow';
  return 'green';
}

export default function TokenBudgetBar({ totalTokens }) {
  const { state, dispatch, isExactMode, fileTokenCounts } = useWorkspace();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();

  const targetBudget = state.packer.targetBudget || 32000;
  const pct = (totalTokens / targetBudget) * 100;
  const pctLabel = pct > 0 && pct < 1 ? '<1' : Math.round(pct).toString();
  const fillPercent = Math.min(100, Math.max(0, pct));
  const remaining = Math.max(0, targetBudget - totalTokens);
  const overBudget = Math.max(0, totalTokens - targetBudget);

  const budgetTone = getBudgetTone(pct);

  const topFiles = useMemo(() => {
    const list = state.checkedPaths
      .map((p) => {
        const f = state.files[p];
        if (!f) return null;
        return { ...f, displayTokens: fileTokenCounts[p] ?? f.tokenCount };
      })
      .filter(Boolean)
      .sort((a, b) => b.displayTokens - a.displayTokens)
      .slice(0, 5);
    const fileTokenSum = state.checkedPaths.reduce(
      (sum, p) => sum + (fileTokenCounts[p] ?? state.files[p]?.tokenCount ?? 0),
      0,
    );
    const maxTokens = list[0]?.displayTokens || 1;
    return list.map((file) => ({
      ...file,
      share: fileTokenSum > 0 ? Math.round((file.displayTokens / fileTokenSum) * 100) : 0,
      relativeWidth: Math.round((file.displayTokens / maxTokens) * 100),
    }));
  }, [state.checkedPaths, state.files, fileTokenCounts]);

  const prefix = isExactMode ? '' : '~';

  return (
    <section
      aria-label="Context token budget"
      className="rk-budget-card rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">Context Budget</h2>
          <span
            role="status"
            aria-live="polite"
            data-budget-tone={budgetTone}
            className="rk-nums rk-budget-tone text-xs font-semibold"
          >
            {prefix}{formatTokenCount(totalTokens)} / {formatTokenCount(targetBudget)} · {pctLabel}%
          </span>
          {isExactMode && (
            <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)]">
              cl100k_base
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>Limit</span>
          <GlideSelect
            options={BUDGET_PRESETS.map((preset) => ({ value: String(preset.value), label: preset.label }))}
            value={String(targetBudget)}
            onChange={(v) => dispatch({ type: 'UPDATE_PACKER', patch: { targetBudget: Number(v) } })}
            ariaLabel="Target token budget limit"
            size="sm"
            radius={8}
            menuWidth={148}
            align="right"
            className="rk-nums"
          />
        </div>
      </div>

      <div className="mt-2.5">
        <button
          type="button"
          className="rk-budget-control"
          aria-label={`Token budget usage, ${pctLabel}%`}
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={() => setDetailsOpen((open) => !open)}
          data-budget-tone={budgetTone}
        >
          <span className="rk-budget-track" aria-hidden="true">
            <span className="rk-budget-fill" style={{ '--usage': fillPercent > 0 ? `max(4px, ${fillPercent}%)` : '0%' }} />
          </span>
          <ChevronDown className={`rk-budget-chevron h-4 w-4 ${detailsOpen ? 'is-open' : ''}`} aria-hidden="true" />
        </button>
        <div id={detailsId} className="rk-disclosure" data-open={detailsOpen} inert={!detailsOpen} aria-hidden={!detailsOpen}>
          <div className="rk-disclosure-content">
            <div className="rk-budget-details">
              <span className="rk-budget-stat">Used <strong>{prefix}{formatTokenCount(totalTokens)}</strong></span>
              <span className="rk-budget-stat">{overBudget > 0 ? 'Over limit' : 'Remaining'} <strong>{prefix}{formatTokenCount(overBudget || remaining)}</strong></span>
              <span className="rk-budget-stat">Limit <strong>{formatTokenCount(targetBudget)}</strong></span>
              <div className="rk-budget-legend" aria-label="Budget usage colors">
                {[
                  ['green', 'Under 50%'], ['yellow', '50–74%'], ['orange', '75–99%'], ['red', '100% or more'],
                ].map(([tone, label]) => (
                  <span key={tone} data-budget-tone={tone}><i aria-hidden="true" />{label}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {state.exactTokenizerStatus === 'error' && state.exactTokenizerError && (
        <p role="alert" className="mt-2 text-xs text-[var(--warn-text)]">
          Using fast estimate (~chars/4): {state.exactTokenizerError}
        </p>
      )}

      {topFiles.length > 0 && (
        <div className="mt-3.5">
          <p className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">
            Heaviest selected files <span className="font-normal">· Relative to largest</span>
          </p>
          <ul className="space-y-1">
            {topFiles.map((file, index) => (
              <li
                key={file.path}
                title={`${file.path} (${prefix}${file.displayTokens.toLocaleString()} tokens)`}
                className="rk-budget-file relative flex items-center justify-between gap-2 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
              >
                <span
                  aria-hidden="true"
                  className="rk-file-share-fill pointer-events-none absolute inset-y-0 left-0"
                  data-budget-tone={getFileTone(file.relativeWidth)}
                  style={{ width: `${file.relativeWidth}%`, '--bar-delay': `${index * 55}ms` }}
                />

                <span className="font-mono-code relative min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">
                  {file.path}
                </span>

                <div className="relative flex shrink-0 items-center gap-2">
                  <span className="rk-nums text-xs text-[var(--text-secondary)]">
                    {prefix}{formatTokenCount(file.displayTokens)}{' '}
                    <span className="text-[var(--text-muted)]">({file.share}%)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'TOGGLE_FILE_CHECK', path: file.path })}
                    aria-label={`Uncheck ${file.path}`}
                    className="rk-transition rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
