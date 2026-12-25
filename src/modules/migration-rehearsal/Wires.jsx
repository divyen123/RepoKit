import { useLayoutEffect, useRef } from 'react';

const KEEP_LOOKING = 900, AFTER_A_MOVE = 350;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/**
 * Lines from a column on the stage to the screens that use it. The two ends live in different places that move
 * on their own, so their positions are read from the page for as long as something moves.
 */
export default function Wires({ container, pairs }) {
  const paths = useRef(new Map());

  useLayoutEffect(() => {
    const box = container.current;
    if (!box || !pairs.length) return undefined;
    let frame = 0, until = performance.now() + KEEP_LOOKING;
    const find = (name, value) => box.querySelector(`[data-${name}="${CSS.escape(value)}"]`);
    const draw = (now) => {
      const { left, top } = box.getBoundingClientRect(), stage = box.querySelector('.rk-stage')?.getBoundingClientRect(), panel = box.querySelector('.rk-screens')?.getBoundingClientRect();
      for (const { id, from, to } of pairs) {
        const path = paths.current.get(id), start = find('uid', from)?.getBoundingClientRect(), end = find('path', to)?.getBoundingClientRect();
        if (!path) continue;
        if (!start || !end || !stage?.width || !panel?.width || panel.left < stage.right - 1) { path.removeAttribute('d'); continue; }
        const x1 = clamp(start.right, stage.left, stage.right) - left, y1 = clamp(start.top + start.height / 2, stage.top, stage.bottom) - top;
        const x2 = end.left - left, y2 = clamp(end.top + end.height / 2, panel.top + 4, panel.bottom - 4) - top, reach = Math.max(48, (x2 - x1) * 0.45);
        path.setAttribute('d', `M${x1} ${y1}C${x1 + reach} ${y1} ${x2 - reach} ${y2} ${x2} ${y2}`);
      }
      frame = now < until ? requestAnimationFrame(draw) : 0;
    };
    const look = () => { until = performance.now() + AFTER_A_MOVE; if (!frame) frame = requestAnimationFrame(draw); };
    const observer = new ResizeObserver(look);
    observer.observe(box);
    const moves = ['scroll', 'wheel', 'pointermove', 'pointerup'];
    for (const type of moves) box.addEventListener(type, look, { capture: true, passive: true });
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const type of moves) box.removeEventListener(type, look, { capture: true });
    };
  }, [container, pairs]);

  return (
    <svg className="rk-wires" aria-hidden="true">
      {pairs.map(({ id, tone }) => <path key={id} ref={(path) => { if (path) paths.current.set(id, path); else paths.current.delete(id); }} data-tone={tone} pathLength="1" />)}
    </svg>
  );
}
