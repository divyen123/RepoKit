import { Pin, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFollow } from '../context/FollowContext.js';
import { pinNoun } from '../core/pin.js';

const SHOWN = 4;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Shown in every suite while something is followed: what it is, where it is used, and what goes with it. */
export default function PinBar({ hasProject, onOpenProject, onShowImpact, onOpenFile, onOpenRelated }) {
  const { pin, files, related, isMissing, isReading, stop } = useFollow();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  if (!pin) return null;

  const list = [...files.values()], screens = list.filter((file) => file.screen).length;
  return (
    <section aria-label="Following" className="rk-pin-bar">
      <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" fill="currentColor" aria-hidden="true" />
      <span className="shrink-0 text-[var(--text-muted)]">Following {pinNoun(pin).toLowerCase()}</span>
      <strong className="min-w-0 truncate font-mono-code font-semibold text-[var(--text-primary)]" title={pin.name}>{pin.name}</strong>
      <span role="status" className="text-[var(--text-secondary)]">
        {!hasProject ? '' : isReading ? 'Reading your files…' : isMissing ? 'Not found in this project' : ''}
      </span>
      {!hasProject && <button type="button" className="rk-dna-button" onClick={onOpenProject}>Open a Project to See Its Files</button>}
      {list.length > 0 && (
        <div ref={root} className="relative">
          <button type="button" className="rk-dna-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {plural(list.length, 'file')}{screens > 0 && `, ${plural(screens, 'screen')}`}
          </button>
          {open && (
            <ul className="rk-pin-files" aria-label={`Files that use ${pin.name}`}>
              {list.map((file) => (
                <li key={file.path}>
                  <button type="button" onClick={() => { setOpen(false); onOpenFile(file.path); }}>
                    <span className="font-mono-code text-[var(--text-primary)]">{file.path}</span>
                    <small>{file.evidence}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {related.length > 0 && (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-[var(--text-muted)]">Same code uses</span>
          {related.slice(0, SHOWN).map((item) => (
            <button key={item.id} type="button" className="rk-pin-chip" title={`In ${item.path}`} onClick={() => onOpenRelated(item)}>{item.label}</button>
          ))}
          {related.length > SHOWN && <span className="text-[var(--text-muted)]">and {related.length - SHOWN} more</span>}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {hasProject && !isMissing && <button type="button" className="rk-ws-ghost-btn" onClick={() => onShowImpact(pin)}>Open Impact Map</button>}
        <button type="button" className="rk-ws-icon-btn" aria-label={`Stop following ${pin.name}`} title="Stop following" onClick={stop}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
      </span>
    </section>
  );
}
