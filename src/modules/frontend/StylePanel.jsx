import { useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { readPlace } from '../../core/page/files.js';
import { shortSelector } from '../../core/page/names.js';
import { textChange, waysToChange } from '../../page/changes.js';
import { byId, idOf, kindOf, nameOf } from '../../page/frame.js';
import StyleFields from './StyleFields.jsx';

/** Everything about one part of the page that can be changed. The values are read from the page each time this is drawn. */
export default function StylePanel({ doc, id, onPick, limit, extra }) {
  const { addChange, changes, onOpenFile } = usePage(), [scope, setScope] = useState('one'), [words, setWords] = useState(null), [note, setNote] = useState('');
  const el = byId(doc, id);
  if (!el) return <p className="rk-fe-hint">This part is not on the page any more.</p>;
  const changed = new Set(changes.filter((change) => change.target === id).map((change) => change.prop));
  const shared = waysToChange(doc, id, 'color', 'rgb(1, 2, 3)').all || waysToChange(doc, id, 'padding-top', '137px').all, repeats = waysToChange(doc, id, 'color', 'rgb(1, 2, 3)').one?.count || 1;
  const change = (prop, value, gesture = '') => {
    const ways = waysToChange(doc, id, prop, value), way = scope === 'all' ? ways.all || ways.one : ways.one || ways.all;
    if (way) addChange({ ...way, gesture: gesture && `${gesture} ${id} ${prop}` });
    setNote(!way ? 'A style marked !important decides this, and it is not in your own files.' : scope === 'one' && way === ways.all ? `Your code marks this with !important, so it changed for all ${way.count} with ${shortSelector(way.selector)}.` : '');
  };
  const text = words?.id === id ? words.value : el.children.length ? null : el.textContent.trim();
  const around = [];
  for (let node = el; node && node.localName !== 'html'; node = node.parentElement) around.unshift(node);
  const place = readPlace(el.dataset.rkSrc), code = place?.line ? `${place.file.split('/').slice(-2).join('/')}:${place.line}` : place?.file.split('/').pop();

  return (
    <div className="rk-fe-style">
      <nav aria-label="Around this part">{around.slice(-5).map((node) => <button key={idOf(node)} type="button" aria-current={node === el || undefined} title={nameOf(node)} onClick={() => onPick(idOf(node))}>{kindOf(node)}</button>)}</nav>
      <h3>{nameOf(el)}</h3>
      {code && <p className="rk-fe-code">{onOpenFile && place.line ? <button type="button" className="rk-fe-link" onClick={() => onOpenFile(place.file.replace(/^\//, ''))}>{code}</button> : <code>{code}</code>}{repeats > 1 && <span> draws {repeats} parts</span>}</p>}
      {extra}
      {shared && shared.count > repeats && (
        <div className="rk-fe-scope">
          <div className="rk-dna-segment" role="group" aria-label="What a change reaches">
            <button type="button" aria-pressed={scope === 'one'} onClick={() => setScope('one')}>{repeats > 1 ? `Only these ${repeats}` : 'Only this one'}</button>
            <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All {shared.count} with <code>{shortSelector(shared.selector, 22)}</code></button>
          </div>
        </div>
      )}
      {note && <p className="rk-fe-hint" role="status">{note}</p>}
      {text ? (
        <label className="rk-fe-words"><span>Words{limit ? ` (${limit})` : ''}</span><textarea rows={2} value={text} onChange={(event) => { setWords({ id, value: event.target.value }); const next = event.target.value.trim() && textChange(doc, id, event.target.value); if (next) addChange({ ...next, gesture: `words ${id}` }); }} onBlur={() => setWords(null)} /></label>
      ) : null}
      <StyleFields el={el} changed={changed} onChange={change} />
    </div>
  );
}
