import { idOf, isInsideDrawing, isShown, nameOf, styleOf } from '../frame.js';
import { whoSets } from '../rules.js';
import { callOf, firstThatWorks, link } from './shared.js';

// Why a part with position: sticky scrolls away.

const isBox = (el) => /auto|scroll|hidden/.test(styleOf(el).overflowY);
/** The overflow of <body> belongs to the window, unless <html> has one of its own. */
const isWindow = (el, doc) => el === doc.documentElement || (el === doc.body && styleOf(doc.documentElement).overflowY === 'visible');

/** Scrolls until the part has to stick, and looks whether it does. */
function trySticking(el) {
  const doc = el.ownerDocument, root = doc.scrollingElement, css = styleOf(el), side = css.top !== 'auto' ? 'top' : css.bottom !== 'auto' ? 'bottom' : null;
  let scroller = root, culprit = null;
  for (let node = el.parentElement; node && !isWindow(node, doc); node = node.parentElement) {
    if (!isBox(node)) continue;
    if (/auto|scroll/.test(styleOf(node).overflowY) && node.scrollHeight > node.clientHeight + 1) { scroller = node; break; }
    culprit ||= node;
  }
  let holder = el.parentElement;
  while (holder.parentElement && styleOf(holder).display === 'contents') holder = holder.parentElement;
  const was = scroller.scrollTop, top = () => (scroller === root ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop), offset = side ? Number.parseFloat(css[side]) || 0 : 0;
  let state = 'sticks';
  if (!side) state = 'no side';
  else {
    scroller.scrollTop = side === 'top' ? 0 : scroller.scrollHeight;
    const box = el.getBoundingClientRect(), around = holder.getBoundingClientRect(), room = side === 'top' ? around.bottom - box.bottom : box.top - around.top;
    const natural = side === 'top' ? box.top - top() - offset : top() + scroller.clientHeight - offset - box.bottom, step = Math.min(120, room / 2);
    if (scroller.scrollHeight <= scroller.clientHeight + 1) state = 'short';
    else if (room < 8) state = 'no room';
    else {
      const from = scroller.scrollTop;
      scroller.scrollTop = side === 'top' ? natural + step : from - natural - step;
      const now = el.getBoundingClientRect(), gone = Math.abs(scroller.scrollTop - from) - natural;
      if (gone < 4) state = 'short';
      else if (Math.abs(side === 'top' ? now.top - top() - offset : top() + scroller.clientHeight - offset - now.bottom) > 2) state = 'scrolls away';
    }
  }
  scroller.scrollTop = was;
  return { state, side, scroller, culprit, holder };
}

function chainOf(el, scroller, notes) {
  const list = [], doc = el.ownerDocument;
  for (let node = el; node && node !== doc.documentElement; node = node.parentElement) {
    const [note, role] = notes.get(node) || [];
    if (note !== undefined || node === scroller || node === doc.body) list.unshift(link(node, note || (node === scroller || (node === doc.body && scroller === doc.scrollingElement) ? 'this scrolls' : ''), role || ''));
    if (node === scroller) break;
  }
  return list;
}

/** { id, kind, title, story, chain, target, culprit, isFine, fix } */
export async function explainSticky(el) {
  const doc = el.ownerDocument, name = nameOf(el), css = styleOf(el), now = trySticking(el), { state, scroller, culprit, holder } = now, side = now.side || 'top', works = () => trySticking(el).state === 'sticks';
  const notes = new Map([[el, [`position: sticky; ${side}: ${now.side ? styleOf(el)[now.side] : 'not set'}`, 'target']]]), base = { id: `sticky ${idOf(el)}`, kind: 'sticky', target: idOf(el) };
  const finish = (more) => ({ ...base, culprit: null, fix: null, isFine: false, ...more, chain: chainOf(el, scroller, notes) });
  if (state === 'sticks') { notes.set(holder, [holder === scroller || holder === doc.body ? 'this scrolls' : 'it sticks inside of this', '']); return finish({ isFine: true, title: 'It sticks', story: `${name} stays at the ${side} until ${callOf(holder)} ends.` }); }
  if (state === 'short') return finish({ isFine: true, title: 'There is too little to scroll', story: `Nothing around ${name} is long enough to scroll at this size, so it has no reason to stick.` });
  if (state === 'no side' && [css.left, css.right].some((value) => value !== 'auto')) return finish({ isFine: true, title: 'It sticks sideways', story: `${name} stays in view when what is around it scrolls to the side.` });
  if (state === 'no side') {
    notes.set(el, ['position: sticky, but no top or bottom', 'culprit']);
    return finish({ title: 'It doesn’t know where to stick', story: `${name} has position: sticky, but no distance to an edge such as top: 0. Without one it moves like everything else.`, culprit: idOf(el), fix: await firstThatWorks(doc, el, [[[el, 'top', '0px']]], works) });
  }
  if (culprit) {
    const box = styleOf(culprit), own = whoSets(culprit, 'overflow-x').winner, prop = own && !own.rule.style.getPropertyValue('overflow') && box.overflowX === 'hidden' ? 'overflow-x' : 'overflow', value = box.overflowX === box.overflowY ? box.overflowX : `${box.overflowX} ${box.overflowY}`;
    notes.set(culprit, [`${prop}: ${prop === 'overflow-x' ? box.overflowX : value}`, 'culprit']);
    const fix = await firstThatWorks(doc, el, [[[culprit, prop, 'clip']], [[culprit, 'overflow', 'clip']], [[culprit, 'overflow', 'visible']]], works);
    return finish({ title: 'It scrolls away', culprit: idOf(culprit), fix, story: `${callOf(culprit)} hides what sticks out of it. That makes it the box in which ${name} sticks, and that box never scrolls. The value clip hides things too, but does not do that.` });
  }
  if (state === 'no room') {
    notes.set(holder, [`only ${Math.round(holder.getBoundingClientRect().height)}px high`, 'culprit']);
    const options = [[[el, 'align-self', 'flex-start']], [[holder, 'align-self', 'stretch']], [[holder, 'display', 'contents']]];
    return finish({ title: 'It has no room to stick', culprit: idOf(holder), fix: await firstThatWorks(doc, el, options, works), story: `A part can only stick inside of the box around it. ${callOf(holder)} is as high as ${name} itself, so both scroll away together.` });
  }
  return finish({ title: 'It scrolls away', story: `${name} should stick, but it moves with the page. RepoKit did not find the reason.` });
}

export const findSticky = (doc) => [...doc.body.querySelectorAll('*')].filter((el) => styleOf(el).position === 'sticky' && isShown(el) && !isInsideDrawing(el) && el.getBoundingClientRect().height > 4 && !/^t[hdr]|^thead$/.test(el.localName));
