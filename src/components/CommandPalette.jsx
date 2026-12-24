import { Braces, Database, File, KeyRound, Search, Zap } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { searchItems } from '../core/search.js';

const ICONS = { action: Zap, file: File, column: Database, env: KeyRound, prompt: Braces };

/** One search box for actions, files, columns, env keys and prompts. */
export default function CommandPalette({ items, note, onChoose, onFollow, onClose }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dialog = useRef(null);
  const list = useRef(null);
  const deferred = useDeferredValue(query);
  const groups = useMemo(() => searchItems(deferred, items), [deferred, items]);
  const flat = groups.flatMap((group) => group.items);
  const current = Math.min(active, flat.length - 1);

  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current, groups]);

  function choose(item, follow = false) {
    if (!item) return;
    onClose();
    if (follow && item.target) onFollow(item.target);
    else onChoose(item);
  }
  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length) setActive((current + (event.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      // The list can lag behind fast typing, so go by the text in the box.
      const shown = deferred === query ? flat : searchItems(query, items).flatMap((group) => group.items);
      choose(shown[deferred === query ? current : 0], event.ctrlKey || event.metaKey);
    }
  }

  return (
    <dialog ref={dialog} className="rk-palette" aria-label="Search everything" onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="rk-palette-box">
        <label className="rk-palette-search">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={handleKeyDown}
            placeholder="Search files, columns, env keys, prompts and actions"
            role="combobox"
            aria-expanded="true"
            aria-controls="rk-palette-list"
            aria-activedescendant={flat[current] ? `rk-palette-${current}` : undefined}
            aria-label="Search everything"
          />
          <kbd>Esc</kbd>
        </label>
        <div ref={list} id="rk-palette-list" role="listbox" aria-label="Results" className="rk-palette-list rk-scroll">
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.label}>
              <p className="rk-palette-heading">{group.label}{group.more > 0 && ` (${group.more} more, keep typing)`}</p>
              {group.items.map((item) => {
                const index = flat.indexOf(item), Icon = ICONS[item.kind];
                return (
                  <div
                    key={item.id}
                    id={`rk-palette-${index}`}
                    role="option"
                    aria-selected={index === current}
                    className="rk-palette-item"
                    onPointerMove={() => setActive(index)}
                    onClick={(event) => choose(item, event.ctrlKey || event.metaKey)}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <span className={`min-w-0 truncate ${item.kind === 'action' ? '' : 'font-mono-code'}`}>{item.label}</span>
                    {item.detail && <small className="min-w-0 truncate">{item.detail}</small>}
                  </div>
                );
              })}
            </div>
          ))}
          {!flat.length && <p className="p-4 text-xs text-[var(--text-muted)]">Nothing matches “{deferred}”.</p>}
        </div>
        <p className="rk-palette-foot">
          <span><kbd>Enter</kbd> opens</span>
          <span><kbd>Ctrl</kbd> <kbd>Enter</kbd> follows a column, key or prompt in every suite</span>
          {note && <span role="status">{note}</span>}
        </p>
      </div>
    </dialog>
  );
}
