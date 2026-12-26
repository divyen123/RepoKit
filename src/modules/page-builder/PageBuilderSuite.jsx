import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { usesTailwind } from '../../core/page/classes.js';
import { tablesOf } from '../../core/page/fields.js';
import { judge } from '../../core/page/findings.js';
import { limitsFor } from '../../core/page/links.js';
import { formFor } from '../../core/page/form.js';
import { box, coreOf, countParts, duplicate, find, fresh, insert, move, remove, setStyle, settle, setWords, toHtml, unitOf } from '../../core/page/tree.js';
import { brokenStretches } from '../../core/page/widths.js';
import { useBuilderState } from '../../hooks/useBuilderState.js';
import { useMedia } from '../../hooks/useMedia.js';
import { usePageCheck } from '../../hooks/usePageCheck.js';
import { usePartDrag } from '../../hooks/usePartDrag.js';
import { useParts } from '../../hooks/useParts.js';
import { idOf } from '../../page/frame.js';
import { emptyFrom } from '../../page/parts.js';
import { slotAt } from '../../page/slots.js';
import DataLink from '../frontend/DataLink.jsx';
import PageBar from '../frontend/PageBar.jsx';
import PageFrame from '../frontend/PageFrame.jsx';
import PageNotice from '../frontend/PageNotice.jsx';
import { Right, Wrong } from '../ui-check/Findings.jsx';
import { marksFor, onOtherScreens } from '../ui-check/marks.js';
import '../ui-check/ui-check.css';
import Handles from './Handles.jsx';
import PartPanel from './PartPanel.jsx';
import SavePanel from './SavePanel.jsx';
import Shelf from './Shelf.jsx';
import './page-builder.css';

const NO_CHANGES = [], CANVAS_CSS = '[data-rk-box]:empty{min-height:64px;outline:1px dashed #8889;outline-offset:-1px}body>main[data-rk-box]:empty{min-height:80vh;outline:0}';

/** What a shelf item becomes on the page. */
const makeNode = (item, look) => (item.box ? box(item.box) : item.table ? formFor(item.table, look) : fresh(item.node));

/** Builds a new page from the parts of the page that is open. */
export default function PageBuilderSuite({ active }) {
  const { page, files, fields, links, pickPage } = usePage(), { tree, change, reset, ...history } = useBuilderState();
  const isWide = useMedia('(min-width: 1180px)'), [place, setPlace] = useState({ page, width: 1280 }), { width } = place;
  const [picked, setPicked] = useState(null), [tab, setTab] = useState('part'), [opened, setOpened] = useState(null), [doc, setDoc] = useState(null), [, redraw] = useReducer((n) => n + 1, 0), api = useRef(null);
  if (place.page !== page) { setPlace({ ...place, page }); setPicked(null); setTab('part'); reset(); }
  const setWidth = useCallback((next) => setPlace((old) => ({ ...old, width: next })), []);
  const found = useParts(page, active), look = found?.look || {}, tables = useMemo(() => tablesOf(fields).filter((table) => table.fields.some((field) => !field.isAuto)), [fields]);
  const isTailwind = useMemo(() => usesTailwind(page.html), [page]), shell = useMemo(() => emptyFrom(page.html, CANVAS_CSS), [page]);
  const canvas = useMemo(() => ({ key: `new ${page.key}`, title: 'The new page', html: `${shell.before}${shell.after}` }), [page, shell]);
  const after = useCallback((frame) => { frame.body.innerHTML = toHtml(tree); }, [tree]), ready = useCallback((frame) => { setDoc(frame); redraw(); }, []);

  // The new page is checked a moment after the last edit, in a copy of its own.
  const [settled, setSettled] = useState(tree), isEmpty = !countParts(tree);
  useEffect(() => { const timer = setTimeout(() => setSettled(tree), 350); return () => clearTimeout(timer); }, [tree]);
  const checked = useMemo(() => ({ html: `${shell.before}${toHtml(settled)}${shell.after}`, width: 1280, height: 860 }), [shell, settled]);
  const { now, scan, isBusy } = usePageCheck({ page: checked, changes: NO_CHANGES, width, isOn: active && !isEmpty });
  const limits = useMemo(() => (now ? limitsFor({ files, fields, texts: now.measured.texts.map((text) => ({ ...text, src: text.link })), chosen: links }) : {}), [now, files, fields, links]);
  const { wrong, right } = useMemo(() => (now ? judge(now.measured, limits) : { wrong: [], right: [] }), [now, limits]), items = useMemo(() => (isEmpty ? [] : [...wrong, ...onOtherScreens(scan, doc, width, wrong)]), [isEmpty, wrong, scan, doc, width]);

  function add(item, slot) {
    const node = makeNode(item, look), at = picked && find(tree, unitOf(tree, picked));
    const target = slot || (at?.node.box ? { parent: at.node.id, index: at.node.children.length } : at?.parent ? { parent: at.parent.id, index: at.index + 1 } : { parent: tree.id, index: tree.children.length });
    change((old) => settle(insert(old, target.parent, target.index, node), node.id));
    setPicked(coreOf(node).id); setTab('part');
  }
  const { drag, grab } = usePartDrag({
    slotFor: (item, x, y) => { const at = api.current?.toPage(x, y); return at?.isInside && doc ? slotAt(doc, tree, at.x, at.y, item.move) : null; },
    onDrop: (item, slot) => { if (item.move) change((old) => settle(move(old, item.move, slot.parent, slot.index), item.move)); else add(item, slot); },
    onClick: (item) => { if (!item.move) add(item); },
  });
  const pick = (id) => { const next = id && find(tree, id) ? id : null; setPicked(next); if (next) setTab('part'); };
  const step = (by) => change((old) => { const at = find(old, unitOf(old, picked)); if (!at?.parent) return old; const index = at.index + by; return index < 0 || index >= at.parent.children.length ? old : move(old, at.node.id, at.parent.id, by > 0 ? index + 1 : index); });
  const drop = () => { const at = find(tree, unitOf(tree, picked)); change((old) => remove(old, at.node.id)); setPicked(at?.parent && at.parent.id !== tree.id ? at.parent.id : null); };
  const copy = () => { const done = duplicate(tree, unitOf(tree, picked)); change(done.tree); setPicked(coreOf(find(done.tree, done.id).node).id); };
  const key = (event) => {
    if (!picked || picked === tree.id) return false;
    if (event.key === 'Delete' || event.key === 'Backspace') drop();
    else if (event.altKey && /^Arrow(?:Up|Left)$/.test(event.key)) step(-1);
    else if (event.altKey && /^Arrow(?:Down|Right)$/.test(event.key)) step(1);
    else return false;
    event.preventDefault();
    return true;
  };
  const current = items.find(({ id }) => id === opened);
  const marks = useMemo(() => (current && tab === 'check' ? marksFor(current) : picked ? [{ id: picked, tone: 'pick' }] : []), [current, tab, picked]);
  const frames = found?.parts.filter((part) => part.group === 'Sections' && /^(?:header|footer|nav)$/.test(part.node.tag)) || [];
  function startWithFrame() { const top = frames.find(({ node }) => node.tag === 'header') || frames.find(({ node }) => node.tag === 'nav'), end = frames.find(({ node }) => node.tag === 'footer'); change((old) => ({ ...old, children: [top && fresh(top.node), box('column'), end && fresh(end.node)].filter(Boolean) })); }
  function fix(item, { edits }) { change((old) => edits.reduce((next, { target, prop, value }) => (item.places || [item.ids]).reduce((sum, ids) => setStyle(sum, ids[item.ids.indexOf(target)] ?? target, { [prop]: value }), next), old)); setOpened(null); }

  const text = now?.measured.texts.find(({ id }) => id === picked);
  const tabs = [['part', 'Part'], ['check', 'Check', items.length], ['save', 'Code']];
  const shelf = <Shelf page={page} parts={found?.parts} tables={tables} width={isWide ? 236 : 300} onGrab={grab} onAdd={(item) => add(item)} />;
  return (
    <div className="rk-fe-module rk-build" data-dragging={drag ? true : undefined}>
      <PageBar width={width} onWidth={setWidth} history={history}><button type="button" className="rk-ws-ghost-btn" disabled={isEmpty} onClick={() => { change((old) => ({ ...old, children: [] })); setPicked(null); }}>Start over</button></PageBar>
      <PageNotice />
      <div className="rk-build-body">
        {shelf}
        {active && (
          <PageFrame page={canvas} changes={NO_CHANGES} width={width} onWidth={setWidth} marks={marks} stretches={scan && !isEmpty ? brokenStretches(scan) : []} after={after} onReady={ready} onPick={pick} onKey={key} api={api} label="The new page"
            onGrab={(el, event) => { let node = el; while (node && !find(tree, idOf(node))) node = node.parentElement; const id = picked && node && find(tree, picked) && idOf(node) !== picked && contained(tree, picked, idOf(node)) ? picked : idOf(node); if (id && id !== tree.id) grab(event, { move: unitOf(tree, id), name: 'Move here' }); }} isQuiet={Boolean(drag)}>
            {({ scale, boxes }) => {
              const mine = boxes.find(({ id, tone }) => id === picked && tone === 'pick'), slot = drag?.slot;
              return (
                <>
                  {mine && picked !== tree.id && !drag && <Handles doc={doc} tree={tree} box={mine} scale={scale} onSize={(styles, gesture) => change((old) => setStyle(old, picked, { ...styles, ...(styles.width ? { flex: 'none' } : {}) }), gesture)} />}
                  {slot && <><i className="rk-slot-box" style={{ left: slot.around.left * scale, top: slot.around.top * scale, width: slot.around.width * scale, height: slot.around.height * scale }} /><i className="rk-slot" style={{ left: slot.line.left * scale, top: slot.line.top * scale, width: slot.line.width * scale || 3, height: slot.line.height * scale || 3 }} /></>}
                  {isEmpty && !drag && <div className="rk-build-empty"><p><b>A new page</b>Drag parts from the left onto it, or click one to add it.</p>{frames.length > 0 && <button type="button" className="rk-dna-button" onClick={startWithFrame}>Start with your header and footer</button>}<button type="button" className="rk-ws-ghost-btn" onClick={pickPage}>Use the parts of another page</button></div>}
                </>
              );
            }}
          </PageFrame>
        )}
        <aside aria-label="The new page">
          <div className="rk-fe-tabs" role="tablist" aria-label="Panels">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" id={`rk-build-${id}`} aria-selected={tab === id} aria-controls="rk-build-panel" onClick={() => setTab(id)}>{label}{count > 0 && <span data-tone="wrong">{count}</span>}</button>)}</div>
          <div id="rk-build-panel" role="tabpanel" aria-labelledby={`rk-build-${tab}`} className="rk-scroll">
            {tab === 'part' && (picked && doc ? <PartPanel doc={doc} tree={tree} id={picked} onPick={pick} onStyle={(styles, gesture) => change((old) => setStyle(old, picked, styles), gesture)} onWords={(text) => change((old) => setWords(old, picked, text), `words ${picked}`)} onStep={step} onCopy={copy} onRemove={drop} extra={text && <DataLink text={text} limit={limits[picked]} />} /> : <p className="rk-fe-hint">Click a part of the new page to change it. Drag it to move it.</p>)}
            {tab === 'check' && (isEmpty ? <p className="rk-fe-hint">The new page is still empty.</p> : <><Wrong items={items} openId={opened} doc={doc} isBusy={isBusy} onOpen={(item) => { setOpened(item?.id ?? null); if (item?.width) setWidth(item.width); }} onEdit={pick} onFix={fix} /><h3 className="rk-build-right">Right</h3><Right items={right} ignored={[]} /></>)}
            {tab === 'save' && <SavePanel tree={tree} isTailwind={isTailwind} />}
          </div>
        </aside>
      </div>
      {drag && <span className="rk-drag-chip" style={{ left: drag.x, top: drag.y }} data-off={!drag.slot || undefined}>{drag.item.name}</span>}
    </div>
  );
}

/** True when `inner` lies in `outer`. Dragging then moves the picked part, not the smallest thing under the pointer. */
function contained(tree, outer, inner) { const found = find(tree, outer); return Boolean(found && find(found.node, inner)); }
