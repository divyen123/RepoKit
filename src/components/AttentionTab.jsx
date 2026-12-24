import { ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import { ModuleHeader } from './WorkspaceUI.jsx';

const SHOWN = 6;
const LEVELS = {
  problem: { label: 'Problem', className: 'text-[var(--err-text)]' },
  risk: { label: 'Check', className: 'text-[var(--warn-text)]' },
};

function Group({ group, onGo }) {
  const [isLong, setLong] = useState(false);
  const items = isLong ? group.items : group.items.slice(0, SHOWN);
  return (
    <section className="rk-ws-panel" aria-label={group.title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{group.title} <span className="rk-nums font-normal text-[var(--text-muted)]">{group.items.length}</span></h2>
        {group.open && <button type="button" className="rk-dna-button" onClick={() => onGo(group.open)}>{group.action}</button>}
      </div>
      <ul className="mt-2 divide-y divide-[var(--border-subtle)]">
        {items.map((item) => (
          <li key={`${item.label}:${item.detail}`}>
            <button type="button" className="rk-attention-row" onClick={() => onGo(item.go)}>
              <span className={`w-14 shrink-0 text-[11px] font-medium ${LEVELS[item.level].className}`}>{LEVELS[item.level].label}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono-code text-xs font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">{item.label}</span>
                <span className="block text-xs text-[var(--text-secondary)]">{item.detail}</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {group.items.length > SHOWN && (
        <button type="button" className="rk-ws-ghost-btn mt-1.5" aria-expanded={isLong} onClick={() => setLong(!isLong)}>
          {isLong ? 'Show fewer' : `Show all ${group.items.length}`}
        </button>
      )}
    </section>
  );
}

/** The first thing a project shows: what may need the user, what is fine, and what was not checked. */
export default function AttentionTab({ attention, repoName, isSample, onGo }) {
  const { groups, clear, waiting, total } = attention;
  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="Needs Attention"
        description={total
          ? `${total} ${total === 1 ? 'thing' : 'things'} to look at in ${repoName}${isSample ? ', the demo project' : ''}.`
          : `Nothing found in ${repoName} so far.`}
      />
      <div className="rk-module-body rk-scroll">
        {groups.map((group) => <Group key={group.id} group={group} onGo={onGo} />)}
        {clear.length > 0 && (
          <section className="rk-ws-panel" aria-label="Looks fine">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Looks Fine</h2>
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)]">
              {clear.map((text) => <li key={text} className="flex items-start gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />{text}.</li>)}
            </ul>
          </section>
        )}
        {waiting.length > 0 && (
          <section className="rk-ws-panel" aria-label="Not checked yet">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Not Checked Yet</h2>
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)]">
              {waiting.map((text) => <li key={text}>{text}</li>)}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
