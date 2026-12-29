/**
 * Tells what is out of sight on purpose, so it is not cut off: a band of words that runs by itself, the slides of a slider, a menu that
 * waits beside the screen until somebody opens it, a picture that fills its frame, something turned in space, and what a closed box keeps.
 * Gives (el) => boolean.
 *
 * The command-line scanner runs this function inside of other pages, so it uses nothing from outside of itself.
 */
export function asideOf(win) {
  const doc = win.document, css = (el) => win.getComputedStyle(el), boxOf = (el) => el.getBoundingClientRect(), rows = new Map();
  // A copy of a page stands still. There, the collector has left a mark on what was running.
  const running = new Set(doc.querySelectorAll('[data-rk-moves]'));
  for (const { effect } of doc.getAnimations?.() || []) {
    try { if (effect.getComputedTiming().iterations === Infinity && !effect.pseudoElement && effect.getKeyframes().some((step) => /translate|matrix/.test(step.transform) || step.translate || step.left || step.right || step.marginLeft)) running.add(effect.target); } catch { /* it has no keyframes */ }
  }
  /** How far the styles of a part move it to the right. */
  const shiftOf = (el, { transform, translate }) => {
    const numbers = transform.startsWith('matrix') ? transform.slice(transform.indexOf('(') + 1).split(',').map(parseFloat) : [], by = parseFloat(translate) || 0;
    return (numbers[numbers.length > 6 ? 12 : 4] || 0) + (/^-?[\d.]+%/.test(translate) ? (by / 100) * el.offsetWidth : by);
  };
  /** A row or a long word that scripts push to and fro. It says so itself, or each part of it fits the window, but not all of them together. */
  const isSlider = (el, style, wide) => {
    const isSaid = /transform/.test(style.willChange);
    if (!isSaid && style.transform === 'none' && style.translate === 'none') return false;
    if (isSaid && el.offsetWidth > wide && Math.abs(shiftOf(el, style)) > 1) return true;
    if (!rows.has(el)) rows.set(el, [...el.children].map(boxOf).filter(({ width, height }) => width > 1 && height > 1));
    const boxes = rows.get(el);
    return boxes.length > 1 && boxes.every((box, i) => (isSaid || box.width <= wide + 2) && (!i || box.left >= boxes[i - 1].right - 2));
  };
  const fills = (box, room) => box.left <= room.left + 1 && box.right >= room.right - 1 && box.top <= room.top + 1 && box.bottom >= room.bottom - 1;
  /** Whether `keeper`, or the window without one, hides something of `el` on purpose. */
  const isMeant = (el, keeper, room) => {
    const isOut = (box) => box.right <= room.left + 1 || box.left >= room.right - 1;
    if (keeper ? room.right - room.left < 8 : boxOf(el).right <= 1) return true;
    if (el.matches('img, video, picture, canvas') && fills(boxOf(el), room)) return true;
    for (let node = el; node && node !== keeper && node !== doc.body; node = node.parentElement) {
      const style = css(node), box = boxOf(node), by = shiftOf(node, style);
      if (running.has(node) || style.transform.startsWith('matrix3d') || isSlider(node, style, room.right - room.left)) return true;
      if (isOut(box) && ((style.position === 'fixed' && !keeper) || (Math.abs(by) > 1 && !isOut({ left: box.left - by, right: box.right - by })))) return true;
    }
    return false;
  };
  return (el) => {
    const rooms = [];
    for (let node = el.parentElement; node && node !== doc.body; node = node.parentElement) if (/hidden|clip/.test(css(node).overflowX)) rooms.push([node, boxOf(node)]);
    rooms.push([null, { left: 0, right: win.innerWidth }]);
    let { left, right } = boxOf(el), isAside = false;
    for (const [keeper, room] of rooms) {
      if (right <= left || (right <= room.right + 1 && left >= room.left - 1)) continue;
      if (!isMeant(el, keeper, room)) return false;
      isAside = true;
      // What this box hides can't be hidden by those around it as well.
      left = Math.max(left, room.left); right = Math.min(right, room.right);
    }
    return isAside;
  };
}
