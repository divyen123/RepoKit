import { dragStyle, sides, px, snapMove } from '../core/page/editor.js';
import { applyChange, drawnTogether, textChange } from './changes.js';
import { byId, idOf, isHtml, isInsideDrawing, nameOf, selectorOf, styleOf } from './frame.js';

export const editable = (el) => el && isHtml(el) && el !== el.ownerDocument.documentElement &&
  !isInsideDrawing(el) && !el.closest('[data-rk-own],script,style,link,meta,template,noscript,head') && idOf(el) !== null;

export function layersOf(doc) {
  if (!doc?.defaultView) return [];
  return [...doc.body.querySelectorAll('[data-rk]')].filter(editable).map((el) => {
    let depth = 0;
    for (let node = el.parentElement; node && node !== doc.body; node = node.parentElement) depth++;
    return { id: idOf(el), name: nameOf(el), tag: el.localName, depth, hidden: !el.getClientRects().length || styleOf(el).visibility === 'hidden' };
  });
}

export function rectOf(el) {
  const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
  return { x, y, w, h };
}

export function readBox(el) {
  const style = styleOf(el), rect = rectOf(el), id = idOf(el);
  const item = { id, rect, translate: style.translate, width: parseFloat(style.width) || rect.w, height: parseFloat(style.height) || rect.h };
  for (const side of sides) for (const part of ['margin', 'padding', 'border']) {
    const prop = part + '-' + side;
    item[prop] = parseFloat(style.getPropertyValue(prop + (part === 'border' ? '-width' : ''))) || 0;
  }
  return item;
}

function identity(el) {
  const src = el.dataset.rkSrc || '';
  const shared = src && drawnTogether(el.ownerDocument, el).length > 1;
  return { target: idOf(el), src, single: true, count: 1, label: nameOf(el), css: selectorOf(el),
    ...(shared && { manual: 'This line renders several elements. Scope the change to this instance by hand.' }) };
}

export function styleEdits(doc, ids, values) {
  return ids.flatMap((id, index) => {
    const el = byId(doc, id);
    if (!editable(el)) return [];
    const props = typeof values === 'function' ? values(el, index) : values, base = identity(el), style = styleOf(el);
    return Object.entries(props).flatMap(([prop, value]) => {
      const was = style.getPropertyValue(prop);
      if (was === value || !CSS.supports(prop, value)) return [];
      const important = el.style.getPropertyPriority(prop) === 'important';
      return [{ ...base, kind: 'inline', prop, value, was, important }];
    });
  });
}

export function editWords(doc, id, value) {
  const change = textChange(doc, id, value);
  return change && { ...change, ...identity(byId(doc, id)) };
}

let copyId = 0;
export function duplicateEdit(el, dx, dy, copy = 'rk-copy-' + ++copyId) {
  const { w, h } = rectOf(el);
  const styles = { position: 'absolute', inset: 'auto', left: px(el.offsetLeft + dx), top: px(el.offsetTop + dy),
    margin: '0', 'box-sizing': 'border-box', width: px(w), height: px(h) };
  return { ...identity(el), kind: 'duplicate', prop: 'Duplicate', was: 'original', copy, styles,
    value: Object.entries(styles).map(([key, val]) => key + ': ' + val + ';').join(' '),
    manual: 'Duplicate the markup and apply the CSS to the new element. Copy the rule from CSS preview.' };
}

export function tryEdits(doc, changes) {
  const undos = changes.map((change) => applyChange(doc, change));
  return () => { for (const undo of undos.reverse()) undo(); };
}

export function dragPlan(doc, ids, mode, edge, duplicate, scale) {
  const elements = ids.map((id) => byId(doc, id)).filter(editable);
  const selected = elements.filter((el) => !elements.some((other) => el !== other && other.contains(el)));
  const items = selected.map(readBox), first = selected[0];
  if (!first || (duplicate && first === doc.body)) return null;
  const peers = [first.parentElement, ...first.parentElement.children].filter((el) => !selected.includes(el))
    .map(rectOf).filter(({ w, h }) => w && h);
  const copies = duplicate && selected.map((el) => duplicateEdit(el, 0, 0).copy);
  return (dx, dy, snap) => {
    const guide = snap && mode === 'move' ? snapMove(items[0].rect, peers, dx, dy, 4 / scale) : { x: dx, y: dy };
    const { x, y } = guide;
    const changes = duplicate ? selected.map((el, i) => duplicateEdit(el, x, y, copies[i])) :
      styleEdits(doc, items.map((item) => item.id), (el, i) => {
        const props = dragStyle(items[i], mode, edge, x, y);
        if (mode === 'resize' && styleOf(el).display === 'inline') props.display = 'inline-block';
        return props;
      });
    return { changes, guide, target: copies ? copies[0] : items[0].id };
  };
}
