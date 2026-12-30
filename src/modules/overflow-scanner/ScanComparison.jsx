import { Bookmark, BookmarkCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { KINDS } from '../../core/page/devices.js';
import { compareScans } from '../../core/page/scanChanges.js';

const titles = Object.fromEntries(KINDS);

export default function ScanComparison({ items, ready, onShow, hidden }) {
  const [pinned, setPinned] = useState(null);
  const [view, setView] = useState('new');
  const [limit, setLimit] = useState(8);
  const comparison = useMemo(() => pinned && ready ? compareScans(pinned, items) : null, [pinned, ready, items]);
  const select = (next) => { setView(next); setLimit(8); };
  if (hidden) return null;

  return (
    <section className="rk-scan-compare" aria-label="Scan comparison">
      <div>
        <button type="button" className="rk-dna-button" disabled={!ready} onClick={() => { setPinned(items); select('new'); }}>
          {pinned ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}{pinned ? 'Replace pin' : 'Pin scan'}
        </button>
        {pinned ? <button type="button" className="rk-dna-button" onClick={() => setPinned(null)}>Unpin</button> : <span>Compare after a fix.</span>}
      </div>
      {pinned && !ready && <p>Waiting for all four screens…</p>}
      {comparison && <>
        <div role="group" aria-label="Findings since pinned scan">
          {Object.entries(comparison).map(([name, list]) => (
            <button type="button" key={name} aria-pressed={name === view} onClick={() => select(name)}>{list.length} {name}</button>
          ))}
        </div>
        <p>{!comparison[view].length && `No ${view} findings. `}Counted per selector and screen.</p>
        {comparison[view].slice(0, limit).map(({ key, selector, label, screen, kind }) => {
          const text = <><b>{label} · {titles[kind]}</b><code>{selector}</code></>;
          const id = JSON.stringify([key, selector, screen]);
          return view === 'resolved' ? <div key={id}>{text}</div> :
            <button type="button" key={id} onClick={() => onShow(items.find((item) => item.key === key))}>{text}</button>;
        })}
        {comparison[view].length > limit && <button className="rk-dna-button" type="button" onClick={() => setLimit(limit + 8)}>Show more</button>}
      </>}
    </section>
  );
}
