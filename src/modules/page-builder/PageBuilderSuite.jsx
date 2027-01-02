import { useCallback, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { basicsOf, boxesOf, kitFor, sectionsOf, STARTS } from '../../core/page/blocks.js';
import { tailwindOf } from '../../core/page/classes.js';
import { contrast } from '../../core/page/contrast.js';
import { tablesOf } from '../../core/page/fields.js';
import { judge } from '../../core/page/findings.js';
import { limitsFor } from '../../core/page/links.js';
import { misplaced, warningFor } from '../../core/page/misplaced.js';
import { PAGE_STATES } from '../../core/page/states.js';
import { box, contains, coreOf, duplicate, emptyPage, find, findIn, fresh, holds, isBlank, isShell, mainOf, moveTo, pageExtras, partName, pathTo, place, setAttrs, setBox, setLines, setStyle, setTag, setWords, step, takeOut, toHtml, unitOf, unwrap, wordsOf, wrapIn } from '../../core/page/tree.js';
import { brokenStretches } from '../../core/page/widths.js';
import { useBuilderState } from '../../hooks/useBuilderState.js';
import { useLiveDoc } from '../../hooks/useLiveDoc.js';
import { useMedia } from '../../hooks/useMedia.js';
import { usePageCheck } from '../../hooks/usePageCheck.js';
import { usePartDrag } from '../../hooks/usePartDrag.js';
import { useParts } from '../../hooks/useParts.js';
import { useTyping } from '../../hooks/useTyping.js';
import { hasPaper, inkOf, paperOf } from '../../page/colors.js';
import { draw } from '../../page/draw.js';
import { byId, idOf, isInsideDrawing, reveal } from '../../page/frame.js';
import { emptyFrom, hostOf } from '../../page/parts.js';
import { slotAt, slotAtRow } from '../../page/slots.js';
import DataLink from '../frontend/DataLink.jsx';
import PageBar from '../frontend/PageBar.jsx';
import PageFrame from '../frontend/PageFrame.jsx';
import PageNotice from '../frontend/PageNotice.jsx';
import RenderingStatus from '../frontend/RenderingStatus.jsx';
import { useRendering } from '../../hooks/useRendering.js';
import { Right, Wrong } from '../ui-check/Findings.jsx';
import { marksFor, onOtherScreens } from '../ui-check/marks.js';
import '../ui-check/ui-check.css';
import Ghost from './Ghost.jsx';
import Handles from './Handles.jsx';
import Outline from './Outline.jsx';
import PartPanel from './PartPanel.jsx';
import PartTools from './PartTools.jsx';
import SavePanel from './SavePanel.jsx';
import DataBindings from './DataBindings.jsx';
import Shelf from './Shelf.jsx';
import './page-builder.css';

const NO_CHANGES = [], NOTHING = {}, NEAR = 44; // this close to the edge of the page it scrolls along
// Empty boxes say what they are, and while something is dragged all boxes show where they are.
const CANVAS_CSS = 'body{min-height:100vh!important}[data-rk-box]:empty{min-height:72px;outline:1px dashed #8889;outline-offset:-1px}[data-rk-box]:empty::before{content:attr(data-rk-name);display:grid;min-height:72px;margin:auto;place-items:center;font:500 13px/1 system-ui,sans-serif;letter-spacing:0;text-transform:none;color:#888}'
  + 'main>section:only-child:empty{min-height:70vh;outline:0}main>section:only-child:empty::before{content:none}[data-rk-dragging] [data-rk-box]{outline:1px dashed #888a;outline-offset:-1px}[data-rk-moving]{opacity:.3}';

/** The page with a new part, or with one of its own in another place. */
const putInto = (tree, item, slot) => (item.move ? moveTo(tree, item.move, slot) : place(tree, slot, item.node));
/** The header and the footer belong to the page, and sections lie below each other between them. */
const kindOf = (tree, node) => (tree.children.includes(node) ? 'page' : mainOf(tree).children.includes(node) ? 'section' : '');
/** The part that a click on something in it means: the one that was put there, and not the smallest thing in it. */
const partOn = (path) => { const at = path.findLastIndex((_, i) => i > 0 && path[i - 1].box); return at < 0 || path[at].tag === 'main' ? null : path[at]; };

/** Builds a new page from ready parts and the parts of the page that is open. */
export default function PageBuilderSuite({ active, focus }) {
  const openSuite = useOpenSuite();
  const { page, files, fields, links, pickPage, setHasDesign } = usePage(), { tree, change, reset, mode, choose, states, hasDesign, cloneSuccess, ...history } = useBuilderState();
  const isWide = useMedia('(min-width: 1180px)'), found = useParts(page, active), look = found?.look || NOTHING, [view, setView] = useState({ page, look, width: 1280 }), { width } = view;
  const [chosen, setChosen] = useState(null), [typing, setTyping] = useState(null), [tab, setTab] = useState('part'), [opened, setOpened] = useState(null), [ignored, setIgnored] = useState([]), [isBig, setIsBig] = useState(false);
  const [doc, setDoc] = useLiveDoc(active), [, redraw] = useReducer((n) => n + 1, 0), room = useRef(null), side = useRef(null), api = useRef(null), clip = useRef(null), least = useRef(0), isEmpty = isBlank(tree);
  if (view.page !== page || view.look !== look) { setView({ ...view, page, look }); if (view.page !== page || !hasDesign) { setChosen(null); setTyping(null); setTab('part'); setIgnored([]); reset(look.ground); } }
  const setWidth = useCallback((next) => setView((old) => ({ ...old, width: next })), []), at = chosen ? find(tree, chosen) : null, picked = at?.parent && at.node.tag !== 'main' ? chosen : null;
  useEffect(() => { setHasDesign(hasDesign); }, [hasDesign, setHasDesign]);

  const kit = useMemo(() => { const all = kitFor(found || {}); return { on: all, boxes: boxesOf(all), basics: basicsOf(all), sections: sectionsOf(all) }; }, [found]);
  const css = useMemo(() => pageExtras(tree).css, [tree]);
  const tables = useMemo(() => tablesOf(fields).filter((table) => table.fields.some((field) => !field.isAuto)), [fields]), tailwind = useMemo(() => tailwindOf(page.html), [page]), shell = useMemo(() => emptyFrom(page.html, CANVAS_CSS + css), [page, css]);
  const canvas = useMemo(() => ({ key: `new ${page.key}`, source: page.source, title: 'The new page', html: `${shell.before}${shell.after}` }), [page, shell]);
  const after = useCallback((frame) => { draw(frame, hostOf(frame), tree); }, [tree]), ready = useCallback((frame) => { setDoc(frame); redraw(); }, [setDoc]);

  // The new page is measured a moment after the last edit, in a copy of its own. Parts in the wrong place are found at once.
  const [settled, setSettled] = useState(tree);
  useEffect(() => { const timer = setTimeout(() => setSettled(tree), 350); return () => clearTimeout(timer); }, [tree]);
  const checked = useMemo(() => ({ source: page.source, html: `${shell.before}${toHtml(settled)}${shell.after}`, width: 1280, height: 860 }), [page, shell, settled]);
  const preview = useRendering(doc);
  const { now, scan, isBusy } = usePageCheck({ page: checked, changes: NO_CHANGES, width, isOn: active && !isEmpty, rendering: preview.data });
  const limits = useMemo(() => (now ? limitsFor({ files, fields, texts: now.measured.texts.map((text) => ({ ...text, src: text.link })), chosen: links }) : {}), [now, files, fields, links]);
  const { wrong, right } = useMemo(() => (now ? judge(now.measured, limits) : { wrong: [], right: [] }), [now, limits]);
  const problems = useMemo(() => (isEmpty ? [] : misplaced(tree).filter(({ id }) => !ignored.includes(id))), [isEmpty, tree, ignored]);
  const items = useMemo(() => (isEmpty ? [] : [...problems, ...[...wrong, ...onOtherScreens(scan, doc, width, wrong)].filter(({ id }) => !ignored.includes(id))]), [isEmpty, problems, wrong, scan, doc, width, ignored]);

  /** Picks a part that is new or has moved, and scrolls to it. */
  const toPart = () => setTab((now) => (now === 'outline' ? now : 'part'));
  const show = (id) => { setChosen(id); toPart(); setTimeout(() => reveal(byId(doc, id), false), 50); };
  /** Where a part goes that was pressed and not dragged: into the picked box, below the picked part, or to the end of the page. */
  function nextSlot({ node, kind }) {
    const main = mainOf(tree), path = picked ? pathTo(tree, picked) : [], home = path[path.indexOf(main) + 1], isInMain = path.includes(main);
    if (kind === 'page') return { parent: tree.id, index: node.tag === 'header' ? 0 : tree.children.length };
    if (kind === 'section') return { parent: main.id, index: isInMain ? main.children.indexOf(home) + 1 : main.children.length };
    if (path.at(-1)?.box) return { parent: picked, index: path.at(-1).children.length };
    for (let i = path.length - 1; i > 1; i--) if (path[i - 1] !== main && holds(path[i - 1])) return { parent: path[i - 1].id, index: path[i - 1].children.indexOf(path[i]) + 1 };
    const last = isInMain ? home : main.children.at(-1);
    return last.box ? { parent: last.id, index: last.children.length } : { parent: main.id, index: main.children.indexOf(last) + 1, isNewSection: true };
  }
  /** The colour behind a place on the new page. */
  const behind = (id) => { const el = byId(doc, id); return (el && paperOf(el)) || undefined; };
  const add = (item) => { const slot = nextSlot(item), node = item.make?.(behind(slot.parent)) || item.node; change(place(tree, slot, node)); show(coreOf(node).id); };
  // Insert through the usual placement and history path, once per handoff, even under Strict Mode.
  const received = useRef(null);
  const insert = useEffectEvent((node) => { setIsBig(false); add({ node: fresh(node) }); });
  useEffect(() => {
    if (!active || focus?.kind !== 'insert-workbench' || received.current === focus) return;
    received.current = focus;
    insert(focus.node);
  }, [active, focus]);

  function slotFor(item, x, y) {
    const row = document.elementFromPoint(x, y)?.closest('[data-outline]'), spot = api.current?.toPage(x, y);
    if (!doc || !(row || spot?.isNear)) return null;
    const slot = row ? slotAtRow(tree, row, y, item) : slotAt(doc, tree, { ...spot, moving: item.move, kind: item.kind, hasForm: Boolean(findIn(item.node, ({ tag }) => tag === 'form')) });
    if (!slot) return null;
    const isTight = slot.room > 0 && least.current > slot.room + 1;
    const paper = !item.paper && item.ink && behind(slot.parent), isUnread = paper && contrast(item.ink, paper) < 1.8;
    return { ...slot, ...(isEmpty ? { words: 'Onto the new page' } : {}), warning: warningFor(tree, putInto(tree, item, slot), item.node.id) || (isTight ? `Too narrow: it needs ${Math.ceil(least.current)}px, and ${Math.floor(slot.room)}px are free` : isUnread ? 'Nobody could read it on this background' : null) };
  }
  const { drag, grab, ghost } = usePartDrag({
    slotFor,
    // Near the top and the end the page scrolls along, and the outline too.
    onPull: (x, y) => {
      const list = side.current?.querySelector('.rk-outline') && side.current.getBoundingClientRect(), isOverList = list && x > list.left && x < list.right, spot = isOverList ? { isNear: true, top: y - list.top, bottom: list.bottom - y } : api.current?.toPage(x, y);
      const by = !spot?.isNear ? 0 : spot.top < NEAR ? spot.top - NEAR : spot.bottom < NEAR ? NEAR - spot.bottom : 0, step = Math.sign(by) * Math.min(16, Math.abs(by) / 3);
      if (!by || !isOverList) return by !== 0 && api.current.scroll(step);
      const before = side.current.scrollTop;
      side.current.scrollTop += step;
      return side.current.scrollTop !== before;
    },
    onDrop: (item, slot) => { const node = item.make?.(behind(slot.parent)) || item.node; change(putInto(tree, { ...item, node }, slot)); setChosen(coreOf(node).id); toPart(); },
    onClick: (item) => { if (!item.move) add(item); },
  });
  const grabNew = (event, item) => grab(event, { ...item, node: item.make() }), addNew = (item) => add({ ...item, node: item.make() }), setLeast = useCallback((next) => { least.current = next; }, []);
  const grabPart = (event, id) => { const { node } = find(tree, unitOf(tree, id)), el = byId(doc, coreOf(node).id); grab(event, { move: node.id, node, name: partName(node), kind: kindOf(tree, node), width: el?.getBoundingClientRect().width, ink: el && inkOf(el), paper: el && hasPaper(el) }); };
  const moving = drag?.item.move, isDragging = Boolean(drag);
  useEffect(() => {
    if (!doc || !isDragging) return undefined;
    const el = moving && byId(doc, coreOf(find(tree, moving)?.node || tree).id);
    doc.documentElement.setAttribute('data-rk-dragging', ''); el?.setAttribute('data-rk-moving', '');
    return () => { doc.documentElement.removeAttribute('data-rk-dragging'); el?.removeAttribute('data-rk-moving'); };
  }, [doc, isDragging, moving, tree]);

  /** Everything around an element of the page, from the outside in. */
  const pathAt = (el) => { let node = el, path = null; while (node && isInsideDrawing(node)) node = node.parentElement; for (; node && !path; node = node.parentElement) path = pathTo(tree, idOf(node)); return (path || []).filter((item) => !isShell(item)); };
  // The first click picks a part as it was put there, the next one what lies in it.
  const aim = (el) => { const path = pathAt(el), part = partOn(path); return !part ? null : !part.box && picked && pathTo(tree, picked).includes(part) ? path.at(-1).id : part.id; };
  const press = (el, event) => { const path = pathAt(el), part = partOn(path); if (part) grabPart(event, picked && path.includes(at.node) && pathTo(tree, picked).includes(part) ? picked : part.id); };
  const pick = (id) => { setChosen(id); if (id) toPart(); };
  const write = (id) => { const node = id && find(tree, id)?.node, words = node && (wordsOf(node) === null ? findIn(node, (item) => wordsOf(item) !== null) : node); if (words) { setChosen(words.id); setTyping(words.id); } };
  useTyping(doc, typing, (words) => { if (words) change((old) => setWords(old, typing, words)); setTyping(null); api.current?.focus(); });

  const unit = picked && find(tree, unitOf(tree, picked));
  const drop = () => { change((old) => takeOut(old, unit.node.id)); setChosen(unit.parent.id); };
  const copy = () => { const done = duplicate(tree, unit.node.id); change(done.tree); show(coreOf(find(done.tree, done.id).node).id); };
  const stepBy = (by) => { change((old) => step(old, picked, by)); show(picked); };
  // The bar on a part goes away while it is dragged, and the focus with it. So the keys count everywhere, except where somebody types.
  const key = useEffectEvent((event) => {
    if (event.target !== document.body && !room.current.contains(event.target)) return;
    const isCtrl = event.ctrlKey || event.metaKey, name = event.key.toLowerCase(), way = event.altKey && { arrowup: -1, arrowleft: -1, arrowdown: 1, arrowright: 1 }[name];
    if (drag || /^(?:INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    const act = isCtrl && name === 'z' ? (event.shiftKey ? history.redo : history.undo) : isCtrl && name === 'y' ? history.redo : isCtrl && name === 'v' ? clip.current && (() => add({ ...clip.current, node: fresh(clip.current.node) }))
      : !unit || (isCtrl && String(window.getSelection())) ? null : isCtrl && /^[cx]$/.test(name) ? () => { clip.current = { node: unit.node, kind: kindOf(tree, unit.node) }; if (name === 'x') drop(); } : isCtrl && name === 'd' ? copy : /^(?:delete|backspace)$/.test(name) ? drop : way ? () => stepBy(way) : null;
    if (act) { event.preventDefault(); event.stopPropagation(); act(); }
  });
  useEffect(() => {
    if (!active) return undefined;
    const listen = (event) => key(event);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, [active]);

  const loud = useMemo(() => problems.filter(({ isQuiet }) => !isQuiet), [problems]);
  // What is wrong with an input is said at its field, because that is what people pick.
  const isOne = unit && (!coreOf(unit.node).box || coreOf(unit.node).name === 'Field');
  const current = items.find(({ id }) => id === opened), problem = unit && loud.find(({ ids }) => ids.includes(picked) || ids.includes(unit.node.id) || (isOne && ids.some((id) => contains(unit.node, id)))), said = problem?.id;
  const marks = useMemo(() => {
    if (current && tab === 'check') return marksFor(current);
    return [...loud.filter(({ id }) => id !== said).map((item) => ({ id: item.ids[0], tone: 'warn', note: item.title })), ...(picked ? [{ id: picked, tone: 'pick' }] : [])];
  }, [current, tab, picked, loud, said]);
  function begin(ids) { change((old) => ids.reduce((next, id) => { const [, , make, kind] = kit.sections.find(([one]) => one === id), node = make(), main = mainOf(next); return place(next, kind === 'page' ? { parent: next.id, index: id === 'header' ? 0 : next.children.length } : { parent: main.id, index: main.children.length }, node); }, old)); }
  function fix(item, { edits, run }) { change((old) => (run ? run(old) : edits.reduce((next, { target, targets, prop, value }) => (targets || (item.places || [item.ids]).map((ids) => ids[item.ids.indexOf(target)] ?? target)).reduce((sum, id) => setStyle(sum, id, { [prop]: value }), next), old))); setOpened(null); }
  const leave = (item) => { setIgnored([...ignored, item.id]); setOpened(null); };
  function review() {
    // The background scan is debounced. Always take the current design, including the latest edit.
    const { before, after } = emptyFrom(page.html, css);
    const html = before + toHtml(tree) + after;
    openSuite('ui-check', { kind: 'builder', page: {
      html, width, height: 860, title: 'Page Builder preview', source: 'builder', key: 'builder', url: '', missing: [], failed: [],
    } });
  }

  const text = now?.measured.texts.find(({ id }) => id === picked), hasFrame = found?.parts.some(({ node }) => /^(?:header|footer)$/.test(node.tag));
  const tabs = [['part', 'Part'], ['outline', 'Outline'], ['check', 'Check', items.length], ['save', 'Code']];
  return (
    <div ref={room} className="rk-fe-module rk-build" data-dragging={isDragging || undefined}>
      <PageBar width={width} onWidth={setWidth} history={history} isBig={isBig} onBig={setIsBig}>
        <DataBindings key={page.key} tree={tree} change={change} picked={picked} shell={shell} doc={doc} />
        <label className="rk-build-state">Page state
          <select className="rk-ws-input" value={mode} onChange={(e) => { setChosen(null); setTyping(null); setIgnored([]); setOpened(null); choose(e.target.value); }}>
            {PAGE_STATES.map((name) => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
          </select>
        </label>
        {mode !== 'success' && !isBlank(states.success) && <button type="button" className="rk-dna-button" title="Replace this state with a copy of Success. You can undo this." onClick={() => { setChosen(null); cloneSuccess(); }}>Copy success layout</button>}
        {focus?.kind === 'insert-workbench' && <button type="button" className="rk-dna-button" onClick={() => openSuite('asset-workbench')}>Back to Asset Workbench</button>}
        {!isEmpty && <button type="button" className="rk-dna-button" onClick={review}>Review in UI Check</button>}
        <button type="button" className="rk-ws-ghost-btn" disabled={isEmpty} onClick={() => { change({ ...tree, children: emptyPage().children }); setChosen(null); }}>Start over</button>
      </PageBar>
      <PageNotice example="“Your parts” on the left come from an example page." purpose="use its parts" />
      <div className="rk-build-body" data-big={isBig || undefined}>
        <Shelf page={page} parts={found?.parts} kitOn={kit.on} boxes={kit.boxes} basics={kit.basics} sections={kit.sections} tables={tables} width={isWide ? 236 : 300} onGrab={grabNew} onAdd={addNew} />
        {active && (
          <PageFrame page={canvas} changes={NO_CHANGES} width={width} onWidth={setWidth} marks={marks} stretches={scan && !isEmpty ? brokenStretches(scan) : []} after={after} onReady={ready} aim={aim} onPick={pick} onGrab={press} onEdit={write} api={api} label="The new page"
            isQuiet={isDragging} isOpen={Boolean(typing)} note={typing ? 'Enter keeps the words, Escape leaves them as they were' : null}>
            {({ scale, boxes, height }) => {
              const mine = boxes.find(({ id, tone }) => id === picked && tone === 'pick'), slot = drag?.slot, sheet = { width: width * scale, height };
              return (
                <>
                  <Ghost ref={ghost} page={page} ground={look.ground || NOTHING} drag={drag} scale={scale} width={width} onLeast={setLeast} />
                  {mine && !drag && !typing && (
                    <>
                      <Handles doc={doc} tree={tree} box={mine} sheet={sheet} scale={scale} onSize={(styles, gesture) => change((old) => setStyle(old, picked, { ...styles, ...(styles.width ? { flex: 'none' } : {}) }), gesture)} />
                      <PartTools name={partName(at.node)} box={mine} sheet={sheet} isInRow={unit.parent.box === 'row'} problem={problem} onGrab={(event) => grabPart(event, picked)} onStep={stepBy} onAround={unit.parent.tag !== 'main' && unit.parent !== tree ? () => pick(unit.parent.id) : null} onCopy={copy} onRemove={drop} onFix={fix} onIgnore={leave} />
                    </>
                  )}
                  {slot?.line && <><i className="rk-slot-box" data-warn={Boolean(slot.warning) || undefined} style={{ left: slot.around.left * scale, top: slot.around.top * scale, width: slot.around.width * scale, height: slot.around.height * scale }} /><i className="rk-slot" data-warn={Boolean(slot.warning) || undefined} style={{ left: slot.line.left * scale, top: slot.line.top * scale, width: slot.line.width * scale || 4, height: slot.line.height * scale || 4 }} /></>}
                  {isEmpty && !drag && found && <div className="rk-build-empty"><p><b>A new page</b>Drag something from the left onto it, or start with a whole page:</p><div>{STARTS.map(([name, ids]) => <button key={name} type="button" className="rk-dna-button" onClick={() => begin(ids)}>{name}</button>)}{hasFrame && <button type="button" className="rk-dna-button" onClick={() => begin(['header', 'footer'])}>Only your header and footer</button>}</div><button type="button" className="rk-ws-ghost-btn" onClick={pickPage}>Use the parts of another page</button></div>}
                </>
              );
            }}
          </PageFrame>
        )}
        <aside aria-label="The new page">
          {active && <RenderingStatus page={page} screens={[{ ...preview, width }]} note={isEmpty ? 'Add a part to check your design.' : 'Comparing the current Page Builder draft.'} />}
          <div className="rk-fe-tabs" role="tablist" aria-label="Panels">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" id={`rk-build-${id}`} aria-selected={tab === id} aria-controls="rk-build-panel" onClick={() => setTab(id)}>{label}{count > 0 && <span data-tone="wrong">{count}</span>}</button>)}</div>
          <div ref={side} id="rk-build-panel" role="tabpanel" aria-labelledby={`rk-build-${tab}`} className="rk-scroll">
            {tab === 'part' && doc && (
              <PartPanel doc={doc} tree={tree} id={picked || tree.id} pictures={found?.parts.filter(({ group }) => group === 'Pictures') || NO_CHANGES} onPick={pick} onStyle={(styles, gesture, id = picked) => change((old) => setStyle(old, id, styles), gesture)} onWords={(words) => change((old) => setWords(old, picked, words), `words ${picked}`)}
                onLines={(id, lines) => change((old) => setLines(old, id, lines), `lines ${id}`)} onAttrs={(id, attrs) => change((old) => setAttrs(old, id, attrs), `attrs ${id} ${Object.keys(attrs)}`)} onTag={(tag) => change((old) => setTag(old, picked, tag))} onBox={(kind) => change((old) => setBox(old, picked, kind))}
                onWrap={(kind) => change((old) => wrapIn(old, unit.node.id, kind === 'card' ? kit.on(behind(unit.parent.id)).card() : box(kind)))} onUnwrap={() => { change((old) => unwrap(old, picked)); setChosen(null); }} extra={text && <DataLink text={text} limit={limits[picked]} />} />
            )}
            {tab === 'outline' && (isEmpty ? <p className="rk-fe-hint">The new page is still empty.</p> : <Outline tree={tree} picked={picked} warned={new Set(loud.map(({ ids }) => ids[0]))} drop={drag?.slot?.row} onPick={pick} onGrab={grabPart} />)}
            {tab === 'check' && (isEmpty ? <p className="rk-fe-hint">The new page is still empty.</p> : <><Wrong items={items} openId={opened} doc={doc} isBusy={isBusy} onOpen={(item) => { setOpened(item?.id ?? null); if (item?.width) setWidth(item.width); if (item) requestAnimationFrame(() => reveal(byId(doc, item.ids[0]))); }} onEdit={pick} onFix={fix} onIgnore={leave} /><h3 className="rk-build-right">Right</h3><Right items={right} ignored={[]} /></>)}
            {tab === 'save' && <SavePanel tree={tree} states={states} doc={doc} tailwind={tailwind} />}
          </div>
        </aside>
      </div>
    </div>
  );
}
