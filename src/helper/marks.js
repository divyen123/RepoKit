import { make, makeBox } from './dock.js';

const STYLE = ':host { all: initial; position: absolute; top: 0; left: 0; z-index: 2147483500; pointer-events: none; } i { position: absolute; box-sizing: border-box; border: 2px solid #d11a42; } i[data-tone="faint"] { border-width: 1px; opacity: 0.5; } b { position: absolute; bottom: 100%; left: -2px; padding: 0 5px; background: #d11a42; color: #fff; font: 700 15px/20px system-ui, sans-serif; } i[data-low] b { top: 0; bottom: auto; }';
let box = null;

/** Draws numbered boxes on the page. They lie on the page itself, so they scroll with it: [{ box, text, tone }]. */
export function showMarks(marks) {
  box ??= makeBox(STYLE);
  const { scrollX, scrollY } = window, { left, top } = box.host.getBoundingClientRect(), wide = document.documentElement.clientWidth;
  box.root.replaceChildren(...marks.map(({ box: { x, y, width, height }, text, tone }) => make('i', { 'data-tone': tone, 'data-low': y < 22, style: `left:${Math.max(0, x) - scrollX - left}px;top:${y - scrollY - top}px;width:${Math.max(8, Math.min(width, wide - Math.max(0, x)))}px;height:${Math.max(8, height)}px` }, text && make('b', {}, text))));
}
