import { AppWindow, FileCode2, KeyRound, Link2 } from 'lucide-react';

/** How many screens, or else files, still use an old name. */
function StillUsed({ old }) {
  const [Icon, noun, count] = old.screens.length ? [AppWindow, 'screen', old.screens.length] : [FileCode2, 'file', old.files.length];
  const text = `${count === 1 ? `1 ${noun} ${old.sure ? 'still asks' : 'may still ask'}` : `${count} ${noun}s ${old.sure ? 'still' : 'may still'} ask`} for ${old.labels.join(' or ')}`;
  return <span className="rk-still" title={text}><Icon aria-hidden="true" />{count}<span className="sr-only"> {text}</span></span>;
}

function Row({ row, index, isNear, isSelected, onSelect, onHover }) {
  const isGone = row.state === 'dropped' || row.state === 'ghost', Icon = row.isKey ? KeyRound : row.isLink ? Link2 : null;
  // The name in the code goes first, because that is the one that no longer works.
  const before = row.was || (!isGone && row.old?.label.split('.').at(-1));
  return (
    <button type="button" tabIndex={-1} className="rk-row nodrag nopan" style={{ '--row': index }} data-uid={row.uid} data-state={row.state} data-old={row.old ? (row.old.sure ? 'sure' : 'maybe') : undefined}
      data-near={isNear || undefined} data-selected={isSelected || undefined}
      onClick={() => onSelect({ uid: row.uid })} onPointerEnter={(event) => onHover({ uid: row.uid }, event)} onPointerLeave={() => onHover(null)}>
      {Icon ? <Icon className="rk-row-icon" data-kind={row.isKey ? 'key' : 'link'} aria-label={row.isKey ? 'Key' : 'Link to another table'} /> : <i className="rk-row-icon" />}
      <span className="rk-row-name">{before && before !== row.name && <><del>{before}</del> </>}{isGone ? <del>{row.name}</del> : row.name}</span>
      {row.old ? <StillUsed old={row.old} /> : <span className="rk-row-type">{row.from && <><del>{row.from}</del> </>}{row.type}{row.type && !row.required ? '?' : ''}</span>}
    </button>
  );
}

/** One table on the stage. The name opens its details, and so does every column. */
export default function StageTable({ data: { table, near, selected, onSelect, onHover } }) {
  const { uid, name, was, state, rows, old } = table, isGone = state === 'dropped' || state === 'ghost', before = was || (!isGone && old?.label);
  return (
    <article className="rk-table" data-state={state} data-old={old ? (old.sure ? 'sure' : 'maybe') : undefined} data-selected={selected === uid || undefined} aria-label={`Table ${name}`}>
      <button type="button" className="rk-table-head nodrag nopan" data-uid={uid} data-near={near?.has(uid) || undefined} onClick={() => onSelect({ uid })}
        onPointerEnter={(event) => onHover({ uid }, event)} onPointerLeave={() => onHover(null)}>
        <strong>{before && before !== name && <><del>{before}</del> </>}{isGone ? <del>{name}</del> : name}</strong>
        {old && <StillUsed old={old} />}
      </button>
      {rows.map((row, index) => <Row key={row.uid} row={row} index={index} isNear={near?.has(row.uid)} isSelected={selected === row.uid} onSelect={onSelect} onHover={onHover} />)}
    </article>
  );
}
