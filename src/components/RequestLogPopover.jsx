import { Send } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getApiHost } from '../core/apiClient.js';
import { groupRequests, otherSites, requestLog } from '../core/requestLog.js';
import { formatBytes } from '../core/tokenEstimator.js';

const STATUS = { waiting: 'Waiting for an answer', ok: '', refused: 'The server refused it', failed: 'No answer from the server' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Every request this page has made. The browser's own list of other sites is shown beside it as a cross-check. */
export default function RequestLogPopover() {
  const entries = useSyncExternalStore(requestLog.subscribe, requestLog.read);
  const [open, setOpen] = useState(false);
  const [sites, setSites] = useState([]);
  const root = useRef(null);
  const button = useRef(null);
  const sent = entries.filter((entry) => entry.sends).length;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  function toggle() {
    if (!open) setSites(otherSites(performance.getEntriesByType('resource').map((entry) => entry.name), [window.location.href, `http://${getApiHost()}`]));
    setOpen(!open);
  }

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="request-log"
        aria-label={`What left this page: ${plural(sent, 'request')} with your data`}
        title="What left this page"
        className="rk-ws-icon-btn relative"
      >
        <Send className="h-3.5 w-3.5" aria-hidden="true" />
        {sent > 0 && <span className="rk-request-count rk-nums" aria-hidden="true">{sent > 99 ? '99+' : sent}</span>}
      </button>
      {open && (
        <section id="request-log" aria-label="What left this page" className="rk-header-popover rk-header-popover-panel rk-request-log right-0">
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">What Left This Page</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {sent
              ? `${plural(sent, 'request')} carried something you typed or loaded.`
              : 'Nothing you typed or loaded has left this page.'}
            {entries.length > sent && ` ${plural(entries.length - sent, sent ? 'other' : 'request')} only fetched or checked something.`}
          </p>
          {entries.length > 0 && (
            <ol className="rk-request-list rk-scroll">
              {groupRequests(entries).map((entry) => (
                <li key={entry.id}>
                  <span className={entry.sends ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>
                    {entry.text}{entry.times > 1 && ` (${entry.times} times)`}
                  </span>
                  <small>
                    {new Date(entry.at).toLocaleTimeString()} · {entry.host || 'RepoKit server'}
                    {entry.size > 0 && ` · ${formatBytes(entry.size)}`}
                    {STATUS[entry.status] && ` · ${STATUS[entry.status]}`}
                  </small>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5 text-[11px] text-[var(--text-muted)]">
            {sites.length
              ? `This page also loaded something from ${sites.map((site) => site.host).join(', ')}. A browser extension can cause this.`
              : 'This page has contacted no other site.'}
            {' '}Repository Hub never uploads your project files. This list is gone when you close the page.
          </p>
        </section>
      )}
    </div>
  );
}
