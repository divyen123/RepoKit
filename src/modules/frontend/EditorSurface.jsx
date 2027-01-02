import { useLayoutEffect, useRef, useState } from 'react';
import { distances, px, sides } from '../../core/page/editor.js';
import { byId, idOf } from '../../page/frame.js';
import { dragPlan, editable, readBox, rectOf, tryEdits } from '../../page/editor.js';

const align = { top: [50, 0, 0, 1], right: [100, 50, -1, 0], bottom: [50, 100, 0, -1], left: [0, 50, 1, 0] };
const placement = ({ x, y, w, h }, scale) => ({ left: x * scale, top: y * scale, width: w * scale, height: h * scale });
const sizeText = (box) => Math.round(box.w) + ' × ' + Math.round(box.h);

function Handles({ mode, box, start }) {
  if (mode === 'resize') return ['nw', 'ne', 'sw', 'se'].map((edge) =>
    <button type="button" aria-label={'Resize ' + edge} key={edge} data-corner={edge} onPointerDown={(event) => start(event, edge)}
      style={{ left: edge[1] === 'w' ? 0 : '100%', top: edge[0] === 'n' ? 0 : '100%', cursor: edge + '-resize' }} />);
  if (mode !== 'spacing') return null;
  return ['padding', 'margin'].flatMap((part) => sides.map((side) => {
    const edge = part + '-' + side, [x, y, u, v] = align[side], step = part === 'padding' ? 8 : -9;
    return <button type="button" key={edge} data-edge={part} aria-label={'Adjust ' + edge} title={edge + ' · ' + px(box[edge])}
      onPointerDown={(event) => start(event, edge)} style={{ left: `calc(${x}% + ${step * u}px)`, top: `calc(${y}% + ${step * v}px)`, cursor: v ? 'ns-resize' : 'ew-resize' }} />;
  }));
}

// Keep the original glass sheet in charge of scrolling, ordinary clicks and keyboard navigation.
export default function EditorSurface({ editor, doc, scale }) {
  const layer = useRef(null), cancel = useRef(null), consumed = useRef(false);
  const [boxes, setBoxes] = useState([]), [hover, setHover] = useState(null), [drag, setDrag] = useState(null);
  const { mode, ids, choose, canEdit, activate, readOnly, setPanel, commit } = editor;
  const key = JSON.stringify(ids);
  useLayoutEffect(() => {
    if (!doc?.defaultView) return undefined;
    let frame;
    const measure = () => {
      if (!doc.defaultView) return;
      setBoxes(JSON.parse(key).map((id) => byId(doc, id)).filter(editable).map(readBox));
    };
    const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    soon();
    doc.addEventListener('scroll', soon, true);
    doc.defaultView.addEventListener('resize', soon);
    return () => { cancelAnimationFrame(frame); doc.removeEventListener('scroll', soon, true); doc.defaultView?.removeEventListener('resize', soon); };
  }, [doc, key, scale, editor.changes, mode, drag]);
  useLayoutEffect(() => () => cancel.current?.(), [doc, mode, scale, editor.changes]);

  function start(event, edge, element) {
    const id = idOf(element) ?? ids[0];
    const targets = ids.includes(id) ? ids : [id];
    const duplicate = event.altKey;
    const plan = dragPlan(doc, targets, duplicate ? 'move' : mode, edge, duplicate, scale);
    if (!plan) return;
    event.stopPropagation(); event.preventDefault();
    layer.current.parentElement.querySelector('.rk-glass-sheet').focus({ preventScroll: true });
    if (!ids.includes(id)) choose(doc, id);
    else activate?.(doc);
    consumed.current = true;
    const x = event.clientX, y = event.clientY;
    let undo, result;
    function move(e) {
      if (!doc.defaultView) { stop(); return; }
      const dx = Math.round((e.clientX - x) / scale), dy = Math.round((e.clientY - y) / scale);
      undo?.();
      if (!dx && !dy) { result = null; undo = null; setDrag(null); return; }
      result = plan(dx, dy, editor.snap && !e.ctrlKey);
      undo = tryEdits(doc, result.changes);
      const target = byId(doc, result.target);
      if (target) setDrag({ ...result, box: readBox(target), edge });
    }
    function stop() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
      window.removeEventListener('keydown', escape, true);
      cancel.current = null;
      undo?.(); setDrag(null);
    }
    function escape(e) { if (e.key === 'Escape') { e.stopPropagation(); stop(); } }
    function finish(e) {
      e.stopPropagation(); stop();
      if (result) commit(result.changes);
    }
    cancel.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    window.addEventListener('keydown', escape, true);
  }

  useLayoutEffect(() => {
    const glass = layer.current.parentElement.querySelector('.rk-glass-sheet');
    const under = (e) => {
      if (!doc?.defaultView) return null;
      const area = layer.current.getBoundingClientRect();
      let el = doc.elementFromPoint((e.clientX - area.left) / scale, (e.clientY - area.top) / scale);
      while (el && !editable(el)) el = el.parentElement;
      return el;
    };
    function pointerdown(e) {
      consumed.current = false;
      if (e.button !== 0 || cancel.current) return;
      const el = under(e);
      if (!el) return;
      if (e.shiftKey) {
        consumed.current = true; e.preventDefault(); e.stopPropagation();
        choose(doc, idOf(el), true); glass.focus({ preventScroll: true }); return;
      }
      if (!canEdit(el)) return;
      if (e.altKey || mode === 'move' || mode === 'resize') {
        const selected = ids.map((id) => byId(doc, id)).find((one) => one?.contains(el));
        start(e, 'se', selected || el);
      }
    }
    const consume = (e) => { if (consumed.current) e.stopPropagation(); };
    function menu(e) {
      const el = under(e);
      if (!el || (e.type === 'dblclick' && !canEdit(el))) return;
      e.preventDefault(); e.stopPropagation();
      choose(doc, idOf(el)); setPanel(e.type === 'dblclick' ? 'Edit text' : 'Element actions');
    }
    function keydown(e) {
      if (cancel.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); e.stopPropagation(); (e.shiftKey ? editor.redo : editor.undo)(); return;
      }
      if (readOnly || !ids.length || !['move', 'resize'].includes(mode) || !e.key.startsWith('Arrow')) return;
      e.preventDefault(); e.stopPropagation();
      const n = e.shiftKey ? 10 : 1;
      const plan = dragPlan(doc, ids, mode, 'se', false, scale);
      if (plan) commit(plan(e.key === 'ArrowRight' ? n : e.key === 'ArrowLeft' ? -n : 0,
        e.key === 'ArrowDown' ? n : e.key === 'ArrowUp' ? -n : 0, false).changes);
    }
    function pointermove(e) {
      if (mode !== 'measure') return;
      const el = under(e);
      setHover(el && !ids.includes(idOf(el)) ? rectOf(el) : null);
    }
    const events = { pointerdown, pointerup: consume, click: consume, contextmenu: menu, dblclick: menu, keydown, pointermove, pointerleave: () => setHover(null) };
    for (const [type, fn] of Object.entries(events)) glass.addEventListener(type, fn);
    return () => { for (const [type, fn] of Object.entries(events)) glass.removeEventListener(type, fn); };
  });
  const main = drag?.box || boxes[0], guide = drag?.guide;
  const target = mode === 'measure' && hover, gap = target && main && distances(target, main.rect);
  return <div className="rk-editor-overlay" ref={layer} data-mode={mode}>
    {target && <div className="rk-edit-box" style={placement(target, scale)}><span>{gap ? `X ${px(gap.x)} · Y ${px(gap.y)}` : sizeText(target)}</span></div>}
    {(drag ? [main] : boxes).map((item, i) => <div className="rk-edit-box" key={item.id} style={placement(item.rect, scale)}>
      {!i && <>
        <span data-low={item.rect.y * scale < 24 || undefined}>{sizeText(item.rect)}
          {guide && (mode === 'spacing' ? ' · ' + drag.edge + ' ' + px(item[drag.edge]) : ` · Δ ${guide.x}, ${guide.y}`)}</span>
        {canEdit(byId(doc, item.id)) && (!editor.doc || editor.doc === doc) && <Handles mode={mode} box={item} start={start} />}
      </>}
    </div>)}
    {guide?.vertical != null && <i style={{ left: guide.vertical * scale, top: 0, bottom: 0, width: 1 }} />}
    {guide?.horizontal != null && <i style={{ top: guide.horizontal * scale, left: 0, right: 0, height: 1 }} />}
  </div>;
}
