import { AlertTriangle, ChevronDown, Info, ShieldAlert } from 'lucide-react';

const STYLES = {
  high: {
    box: 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--text-primary)]',
    icon: ShieldAlert,
    iconColor: 'text-[var(--err-text)]',
    itemColor: 'text-[var(--text-secondary)]',
    countPill: 'border border-[var(--err-border)] bg-[var(--bg-card)] text-[var(--err-text)]',
  },
  medium: {
    box: 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--text-primary)]',
    icon: AlertTriangle,
    iconColor: 'text-[var(--warn-text)]',
    itemColor: 'text-[var(--text-secondary)]',
    countPill: 'border border-[var(--warn-border)] bg-[var(--bg-card)] text-[var(--warn-text)]',
  },
  info: {
    box: 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]',
    icon: Info,
    iconColor: 'text-[var(--accent-text)]',
    itemColor: 'text-[var(--text-secondary)]',
    countPill: 'border border-[var(--accent-border)] bg-[var(--bg-card)] text-[var(--accent-text)]',
  },
};

export default function SafetyBanner({
  severity = 'medium',
  title,
  items = [],
  actions = null,
  compact = false,
  collapsible = false,
  defaultOpen = true,
}) {
  const theme = STYLES[severity] || STYLES.medium;
  const Icon = theme.icon;

  return (
    <div
      role={severity === 'high' ? 'alert' : 'status'}
      className={`rounded-lg border ${theme.box} ${compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-3 text-sm'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${theme.iconColor}`} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {collapsible && items.length > 0 ? (
              <details className="rk-details group" open={defaultOpen}>
                <summary className="flex cursor-pointer items-center gap-2 font-medium leading-snug select-none">
                  <span className="text-[13px]">{title}</span>
                  <span className={`rk-nums rounded-full px-1.5 py-0.5 text-[11px] font-medium ${theme.countPill}`}>
                    {items.length}
                  </span>
                  <ChevronDown
                    className="rk-transition h-3.5 w-3.5 text-[var(--text-muted)] group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <ul className={`mt-2 space-y-1.5 border-t border-[var(--border-subtle)] pt-2 text-xs leading-relaxed ${theme.itemColor}`}>
                  {items.map((item, i) => (
                    <li key={`${i}-${typeof item === 'string' ? item : item.key}`} className="break-words">
                      {typeof item === 'string' ? item : item.content}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <>
                <p className={`${compact ? 'text-xs' : 'text-[13px]'} font-medium leading-snug`}>
                  {title}
                </p>
                {items.length > 0 && (
                  <ul className={`mt-1.5 space-y-1 text-xs leading-relaxed ${theme.itemColor}`}>
                    {items.map((item, i) => (
                      <li key={`${i}-${typeof item === 'string' ? item : item.key}`} className="break-words">
                        {typeof item === 'string' ? item : item.content}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
    </div>
  );
}
