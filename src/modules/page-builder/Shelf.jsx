import { ChevronsUpDown, Columns3, Heading1, Heading2, IdCard, Image, LayoutGrid, LetterText, Link2, List, Minus, MoveVertical, RectangleHorizontal, Rows3, SquareCheck, Table2, TextCursorInput, TextInitial, TextQuote } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { colorText, contrast } from '../../core/page/contrast.js';
import { fresh, toHtml } from '../../core/page/tree.js';
import { frameHtml } from '../../page/frame.js';
import { emptyFrom, GROUPS } from '../../page/parts.js';

const ICONS = { row: Columns3, column: Rows3, grid: LayoutGrid, card: IdCard, title: Heading1, heading: Heading2, text: TextInitial, button: RectangleHorizontal, link: Link2, picture: Image, field: TextCursorInput, long: LetterText, menu: ChevronsUpDown, check: SquareCheck, list: List, quote: TextQuote, table: Table2, divider: Minus, space: MoveVertical };
/** A small drawing of each section: boxes as x y width height on 72 by 44. `*` marks what stands out, `_` an empty place. */
const ART = {
  header: '*4 6 14 4, 26 6 8 3, 38 6 8 3, *56 5 12 6, 0 15 72 1', footer: '0 27 72 1, *4 33 16 4, 40 33 8 3, 52 33 8 3',
  welcome: '*18 10 36 6, 14 20 44 3, *24 29 11 6, 37 29 11 6', split: '*6 10 24 5, 6 19 26 3, 6 24 22 3, *6 31 10 6, 40 8 26 29', cards: '*6 6 22 4, 6 15 18 23, 27 15 18 23, 48 15 18 23',
  steps: '*6 9 6 8, 6 21 16 3, 6 27 13 3, *28 9 6 8, 28 21 16 3, 28 27 13 3, *50 9 6 8, 50 21 16 3, 50 27 13 3', numbers: '*7 13 13 9, 7 26 15 3, *29 13 13 9, 29 26 15 3, *51 13 13 9, 51 26 15 3',
  prices: '6 8 18 30, 27 5 18 36, 48 8 18 30, *10 31 10 4, *31 34 10 4, *52 31 10 4', questions: '*6 6 22 4, *6 16 32 3, 6 22 44 2, 6 27 60 1, *6 32 28 3, 6 38 60 1', pictures: '6 6 18 15, 27 6 18 15, 48 6 18 15, 6 24 18 15, 27 24 18 15, 48 24 18 15',
  list: '*6 8 26 3, 6 13 34 2, 54 8 12 6, 6 19 60 1, *6 26 22 3, 6 31 34 2, 54 26 12 6, 6 37 60 1', overview: '*6 6 20 5, *54 6 12 5, 6 16 60 5, 6 25 60 2, 6 31 60 2, 6 37 60 2', signin: '_21 4 30 36, *25 8 14 4, 25 16 22 5, 25 24 22 5, *25 32 22 4',
  contact: '*6 9 20 5, 6 18 22 3, 38 6 28 5, 38 14 28 5, 38 22 28 9, *38 34 11 5', banner: '3 12 66 20, *9 19 24 6, *51 19 12 6', two: '_6 8 28 28, _38 8 28 28', three: '_6 8 18 28, _27 8 18 28, _48 8 18 28', side: '_6 8 14 28, _24 8 42 28',
};
const Art = ({ id }) => <svg viewBox="0 0 72 44" aria-hidden="true">{ART[id].split(', ').map((one) => { const [x, y, width, height] = one.replace(/^[*_]/, '').split(' ').map(Number); return <rect key={one} x={x} y={y} width={width} height={height} rx="1.5" data-kind={{ '*': 'main', _: 'empty' }[one[0]]} />; })}</svg>;

const SHELF_CSS = 'html,body,[data-rk-host]{zoom:1!important}body,[data-rk-host]{min-height:0!important;max-width:none!important;margin:0!important;padding:0!important;background-image:none}[data-shelf]{box-sizing:border-box;display:flow-root;overflow:hidden;padding:7px;border-bottom:1px solid #8883}[data-shelf]>div{width:max-content}';
/** Every part lies on the colour it stood on. Over a picture nobody knows that one, so light words get a dark one. */
const groundFor = ({ ink, paper, behind }) => (behind && (paper || !ink || contrast(ink, behind) > 1.6) ? colorText(behind) : ink && !paper && contrast(ink, [255, 255, 255]) < 2.5 ? '#3a3f45' : '#fff');
const WIDE = /Fields|Cards|Texts|Tables|Sections|Pictures/, MOST_TALL = 240;
/** Everything on the shelf can be dragged, or pressed to add it below what is picked. */
const holdOf = (item, { onGrab, onAdd }) => ({ type: 'button', title: 'Drag it onto the page, or click to add it', onPointerDown: (event) => onGrab(event, item), onClick: (event) => { if (event.detail === 0) onAdd(item); } });

/** Where the samples lie in their frame. */
function placesIn(doc, width) {
  const shelves = [...doc?.querySelectorAll('[data-shelf]') || []];
  // Some parts are bigger here than on their page. All of a part has to be seen.
  for (const { firstElementChild: part } of shelves) {
    const boxes = [part, ...part.children].map((el) => el.getBoundingClientRect()), wide = Math.max(...boxes.map((box) => box.width)), tall = Math.max(...boxes.map((box) => box.height)), fit = Math.min(1, (width - 14) / wide, MOST_TALL / tall);
    if (fit < 0.98) part.style.zoom = Number(part.style.zoom) * fit;
  }
  return shelves.map((el) => { const box = el.getBoundingClientRect(); return { top: box.top, height: box.height }; });
}

/** The parts of one group, drawn with the page's own styles. A sheet of buttons lies on them, because the parts themselves do nothing.
    The frame is as wide as a screen, so that no part changes into its phone version. */
function Samples({ page, parts, width, ...actions }) {
  const frame = useRef(null), [places, setPlaces] = useState([]);
  const source = useMemo(() => {
    const { before, after } = emptyFrom(page.html, SHELF_CSS);
    return frameHtml(`${before}${parts.map((part) => { const zoom = Math.min(1, (width - 16) / part.width); return `<div data-shelf style="width:${width}px;background:${groundFor(part)}"><div style="zoom:${zoom}${WIDE.test(part.group) ? `;width:${part.width}px` : ''}">${toHtml(part.node)}</div></div>`; }).join('')}${after}`, page.source === 'folder');
  }, [page, parts, width]);
  useLayoutEffect(() => { const doc = frame.current?.contentDocument; doc?.fonts?.ready.then(() => setPlaces(placesIn(doc, width))); }, [source, width]);
  const height = places.length ? places.at(-1).top + places.at(-1).height : 40;
  return (
    <div className="rk-shelf-samples" style={{ height }}>
      <iframe ref={frame} title="Parts of your page" aria-hidden="true" tabIndex={-1} sandbox="allow-same-origin" srcDoc={source} onLoad={({ target }) => setPlaces(placesIn(target.contentDocument, width))} style={{ width: Math.max(page.width, 1280), height }} />
      {places.map(({ top, height: tall }, i) => parts[i] && <button key={parts[i].id} {...holdOf(parts[i], actions)} style={{ top, height: tall }} aria-label={`Add ${parts[i].name}`} />)}
    </div>
  );
}

/** The parts of the open page as things to drag, by group. Its header and footer belong to the page, and its sections lie below each other. */
const groupsOf = (parts = []) => Object.groupBy(parts.map((part) => { const { tag } = part.node; return { ...part, make: () => fresh(part.node), kind: /^(?:header|footer)$/.test(tag) ? 'page' : tag === 'section' ? 'section' : '' }; }), ({ group }) => group);
const TABS = [['basic', 'Basic'], ['sections', 'Sections'], ['yours', 'Your parts']];
/** What can be put on the new page: boxes and single parts, whole sections, and everything that the open page and its database have. */
export default function Shelf({ page, parts, kitOn, boxes, basics, sections, tables, width, onGrab, onAdd }) {
  const [tab, setTab] = useState('basic'), [group, setGroup] = useState('Buttons'), actions = { onGrab, onAdd };
  const own = useMemo(() => groupsOf(parts), [parts]);
  const groups = GROUPS.filter((name) => name in own), shown = group in own ? group : groups[0];
  return (
    <section className="rk-shelf" aria-label="Parts">
      <div className="rk-fe-tabs" role="tablist" aria-label="Kinds of parts">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`rk-shelf-${id}`} aria-selected={tab === id} aria-controls="rk-shelf-panel" onClick={() => setTab(id)}>{label}</button>)}</div>
      <div id="rk-shelf-panel" role="tabpanel" aria-labelledby={`rk-shelf-${tab}`} className="rk-scroll">
        {!parts ? <p className="rk-fe-hint" role="status">Looking for the parts of your page…</p> : (
          <>
            {tab === 'basic' && (
              <>
                <div className="rk-shelf-boxes">{boxes.map(([id, name, hint, make]) => { const Icon = ICONS[id]; return <button key={id} {...holdOf({ id, name, make }, actions)}><Icon aria-hidden="true" /><span><b>{name}</b>{hint}</span></button>; })}</div>
                <div className="rk-shelf-tiles">{basics.map(([id, name, make]) => { const Icon = ICONS[id]; return <button key={id} {...holdOf({ id, name, make }, actions)}><Icon aria-hidden="true" />{name}</button>; })}</div>
              </>
            )}
            {tab === 'sections' && <div className="rk-shelf-art">{sections.map(([id, name, make, kind = 'section']) => <button key={id} {...holdOf({ id, name, make, kind }, actions)}><Art id={id} />{name}</button>)}</div>}
            {tab === 'yours' && (
              <>
                {!groups.length ? <p className="rk-fe-hint">No parts were found on this page. Open another one.</p> : (
                  <>
                    <div className="rk-shelf-groups">{groups.map((name) => <button key={name} type="button" className="rk-dna-button" aria-pressed={name === shown} onClick={() => setGroup(name)}>{name} <span>{own[name].length}</span></button>)}</div>
                    <Samples key={shown} page={page} parts={own[shown]} width={width} {...actions} />
                  </>
                )}
                {tables.length > 0 && <><h2>A form for your data</h2><div className="rk-shelf-tables">{tables.slice(0, 30).map((table) => <button key={table.name} {...holdOf({ id: `table ${table.name}`, name: `Form for ${table.name}`, make: (paper) => kitOn(paper).form(table) }, actions)}><Table2 aria-hidden="true" /> {table.name}</button>)}</div></>}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
