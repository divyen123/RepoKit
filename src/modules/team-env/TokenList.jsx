import { Ban } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const day = (value) => new Date(value).toLocaleDateString([], { dateStyle: 'medium' });

function TokenRow({ token, busy, onCancel }) {
  const [asking, setAsking] = useState(false);
  const mainButton = useRef(null); // the button that gets the focus: Keep while asking, Cancel otherwise
  const used = useRef(false); // so a list that just appeared doesn't take the focus

  useEffect(() => {
    if (used.current) mainButton.current?.focus();
  }, [asking]);

  function ask(next) {
    used.current = true;
    setAsking(next);
  }

  const about = [
    token.mine ? 'You' : token.owner,
    token.allowedEnvs.join(', '),
    token.lastUsedAt ? `Last used ${day(token.lastUsedAt)}` : 'Never used',
    `Expires ${day(token.expiresAt)}`,
  ];

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2.5 py-2">
      {asking ? (
        <div
          role="alertdialog"
          aria-label={`Cancel the token ${token.label}?`}
          onKeyDown={(e) => { if (e.key === 'Escape') ask(false); }}
          className="contents"
        >
          <div className="min-w-0 flex-1 basis-44">
            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">Cancel “{token.label}”?</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Everything that uses it stops working right away.</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button ref={mainButton} type="button" disabled={busy} onClick={() => ask(false)} className="rk-dna-button">
              Keep
            </button>
            <button type="button" disabled={busy} onClick={() => void onCancel(token)} className="rk-handoff-danger-btn disabled:opacity-50">
              Cancel Token
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1 basis-44">
            <p className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-xs font-medium text-[var(--text-primary)]">{token.label}</span>
              <span className="shrink-0 font-mono-code text-[10px] text-[var(--text-muted)]" title="How this token starts">{token.tokenPrefix}…</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{about.join(' · ')}</p>
          </div>
          {token.canCancel && (
            <button
              ref={mainButton}
              type="button"
              disabled={busy}
              onClick={() => ask(true)}
              aria-label={`Cancel the token ${token.label}`}
              className="rk-ws-ghost-btn inline-flex shrink-0 items-center gap-1"
            >
              <Ban className="h-3 w-3" aria-hidden="true" /> Cancel
            </button>
          )}
        </>
      )}
    </li>
  );
}

/** The project's working command-line tokens. `tokens` is null until they are loaded. */
export default function TokenList({ tokens, busy, onCancel }) {
  if (!tokens?.length) {
    const text = tokens ? 'No active tokens. Create one to download secrets with the command-line tool.' : busy && 'Loading tokens…';
    return text ? (
      <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 text-[11px] text-[var(--text-muted)]">{text}</p>
    ) : null;
  }
  return (
    <ul
      aria-label="Active command-line tokens"
      className="min-h-0 flex-1 divide-y divide-[var(--border-subtle)] overflow-auto rounded-lg border border-[var(--border-subtle)]"
    >
      {tokens.map((token) => <TokenRow key={token.id} token={token} busy={busy} onCancel={onCancel} />)}
    </ul>
  );
}
