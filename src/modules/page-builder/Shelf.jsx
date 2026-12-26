import { Columns3, Rows3, Table2 } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toHtml } from '../../core/page/tree.js';
import { frameHtml } from '../../page/frame.js';
import { emptyFrom, GROUPS } from '../../page/parts.js';

const SHELF_CSS = 'body{min-height:0!important;margin:0!important;padding:0!important;background-image:none}[data-shelf]{box-sizing:border-box;display:flow-root;overflow:hidden;padding:7px;border-bottom:1px solid #8883}[data-shelf]>div{width:max-content}';

/** The parts of one group, drawn with the page's own styles. A sheet of buttons lies on them, because the parts themselves do nothing.
    The frame is as wide as a screen, so that no part changes into its phone version. */
function Samples({ page, parts, width, onGrab, onAdd }) {
  const frame = useRef(null), [places, setPlaces] = useState([]);
  const source = useMemo(() => {
    const { before, after } = emptyFrom(page.html, SHELF_CSS);
    return frameHtml(`${before}${parts.map((part) => { const zoom = Math.min(1, (width - 16) / part.width); return `<div data-shelf style="width:${width}px"><div style="zoom:${zoom}${/Fields|Cards|Texts|Tables|Sections|Pictures/.test(part.group) ? `;width:${part.width}px` : ''}">${toHtml(part.node)}</div></div>`; }).join('')}${after}`);
  }, [page, parts, width]);
  const load = () => { const doc = frame.current?.contentDocument; if (doc?.body) setPlaces([...doc.querySelectorAll('[data-shelf]')].map((el) => { const box = el.getBoundingClientRect(); return { top: box.top, height: box.height }; })); };
  useLayoutEffect(() => { const doc = frame.current?.contentDocument; doc?.fonts?.ready.then(load); }, [source]);
  const height = places.length ? places.at(-1).top + places.at(-1).height : 40;
  return (
    <div className="rk-shelf-samples" style={{ height }}>
      <iframe ref={frame} title="Parts of your page" aria-hidden="true" tabIndex={-1} sandbox="allow-same-origin" srcDoc={source} onLoad={load} style={{ width: Math.max(page.width, 1280), height }} />
      {places.map(({ top, height: tall }, i) => parts[i] && <button key={parts[i].id} type="button" style={{ top, height: tall }} title="Drag it onto the page, or click to add it" aria-label={`Add ${parts[i].name}`} onPointerDown={(event) => onGrab(event, parts[i])} onClick={(event) => { if (event.detail === 0) onAdd(parts[i]); }} />)}
    </div>
  );
}

/** Everything that can be put on the new page: rows and columns, forms for the project's tables, and the parts of the page. */
export default function Shelf({ page, parts, tables, width, onGrab, onAdd }) {
  const [group, setGroup] = useState('Buttons'), counts = useMemo(() => Map.groupBy(parts || [], (part) => part.group), [parts]);
  const groups = GROUPS.filter((name) => counts.has(name)), shown = counts.has(group) ? group : groups[0];
  const plain = [{ id: 'row', box: 'row', name: 'Row', hint: 'Side by side', Icon: Columns3 }, { id: 'column', box: 'column', name: 'Column', hint: 'Below each other', Icon: Rows3 }];
  return (
    <section className="rk-shelf rk-scroll" aria-label="Parts">
      <h2>Layout</h2>
      <div className="rk-shelf-layout">{plain.map((item) => <button key={item.id} type="button" onPointerDown={(event) => onGrab(event, item)} onClick={(event) => { if (event.detail === 0) onAdd(item); }}><item.Icon aria-hidden="true" /><span><b>{item.name}</b>{item.hint}</span></button>)}</div>
      {tables.length > 0 && <><h2>A form for your data</h2><div className="rk-shelf-tables">{tables.slice(0, 30).map((table) => <button key={table.name} type="button" onPointerDown={(event) => onGrab(event, { id: `table ${table.name}`, table, name: `Form for ${table.name}` })} onClick={(event) => { if (event.detail === 0) onAdd({ table }); }}><Table2 aria-hidden="true" /> {table.name}</button>)}</div></>}
      <h2>From your page</h2>
      {!parts ? <p className="rk-fe-hint" role="status">Looking for parts…</p> : !groups.length ? <p className="rk-fe-hint">No parts were found on this page. Open another one.</p> : (
        <>
          <div className="rk-shelf-groups">{groups.map((name) => <button key={name} type="button" className="rk-dna-button" aria-pressed={name === shown} onClick={() => setGroup(name)}>{name} <span>{counts.get(name).length}</span></button>)}</div>
          <Samples key={shown} page={page} parts={counts.get(shown)} width={width} onGrab={onGrab} onAdd={onAdd} />
        </>
      )}
    </section>
  );
}
