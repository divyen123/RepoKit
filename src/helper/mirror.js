import { BARS_CSS } from '../core/page/widths.js';
import { reveal } from '../page/frame.js';
import { goToPlace, placeOf } from '../page/sync.js';

// Does on this screen what somebody does on another one. Parts are found by their way through the page: "0/2/1".

export const pathOf = (el) => { const steps = []; for (let node = el; node?.parentElement; node = node.parentElement) steps.unshift([...node.parentElement.children].indexOf(node)); return steps.join('/'); };
export const byPath = (doc, path) => (path === null || path === undefined ? null : String(path).split('/').filter(Boolean).reduce((node, step) => node?.children[step] ?? null, doc.documentElement));
const PATHS = { idOf: (el) => (el ? pathOf(el) : null), byId: byPath };

export function watchHand(send) {
  let isFollowing = 0, next = 0;
  document.addEventListener('scroll', ({ target }) => {
    if (Date.now() - isFollowing < 200) return;
    cancelAnimationFrame(next);
    next = requestAnimationFrame(() => send({ type: 'scroll', place: placeOf(document, target === document ? null : target, PATHS) }));
  }, true);
  for (const type of ['click', 'input', 'change']) document.addEventListener(type, (event) => {
    if (!event.isTrusted || event.target.closest?.('[data-rk-own]')) return;
    const el = event.target;
    if (type === 'click') send({ type: 'hand', what: 'click', path: pathOf(el) });
    else if (el.type !== 'password' && 'value' in el && el.type !== 'file') send({ type: 'hand', what: type, path: pathOf(el), value: el.value, isChecked: el.checked });
  }, true);
  return {
    scroll(place) { isFollowing = Date.now(); goToPlace(document, place, PATHS); },
    hand({ what, path, value, isChecked }) {
      const el = byPath(document, path);
      if (!el) return;
      if (what === 'click') { for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new (name.startsWith('pointer') ? PointerEvent : MouseEvent)(name, { bubbles: true, cancelable: true })); el.click?.(); return; }
      if (/checkbox|radio/.test(el.type) || typeof value !== 'string') { if (el.checked === isChecked) return; }
      // React only notices a value that is set the way the browser sets it.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, value);
      el.dispatchEvent(new Event(what, { bubbles: true }));
    },
  };
}
export const scrollToPart = (path) => reveal(byPath(document, path));

/** On the phone and the tablet of the scanner, the app is as wide as the screen. */
export function hideBars() {
  if (document.querySelector('style[data-rk-own="bars"]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-rk-own', 'bars');
  style.textContent = BARS_CSS;
  document.head.append(style);
}
