import { ChevronRight, FolderOpen, SlidersHorizontal } from 'lucide-react';

export function ModuleHeader({ title, description, badge = null, actions = null }) {
  return (
    <header className="rk-module-header">
      <div className="min-w-0 flex-[1_1_13rem]">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="rk-module-title">{title}</h1>
          {badge}
        </div>
        {description && <p className="rk-module-desc">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div>}
    </header>
  );
}

export function AdvancedDisclosure({
  title = 'Advanced Options',
  hint = '',
  open = false,
  onReset = null,
  resetLabel = 'Reset defaults',
  className = '',
  children,
}) {
  return (
    <details className={`rk-adv-disclosure ${className}`} open={open || undefined}>
      <summary className="rk-adv-summary">
        <ChevronRight className="rk-adv-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        <span className="font-semibold text-[var(--text-primary)]">{title}</span>
        {hint && <span className="ml-auto hidden truncate text-[11px] font-normal text-[var(--text-muted)] sm:inline">{hint}</span>}
      </summary>
      <div className="rk-adv-body">
        {children}
        {onReset && (
          <div className="mt-3 flex justify-end border-t border-[var(--border-subtle)] pt-2">
            <button type="button" className="rk-ws-ghost-btn" onClick={onReset}>
              {resetLabel}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

export function WorkspaceEmptyState({ title, description, onLoadRepo = null }) {
  return (
    <div className="rk-empty-state">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">{description}</p>}
      {onLoadRepo && (
        <button type="button" onClick={onLoadRepo} className="rk-cta rk-ws-btn mt-3 inline-flex items-center gap-1.5">
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Load Repository</span>
        </button>
      )}
    </div>
  );
}
