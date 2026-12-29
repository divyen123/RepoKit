import { useCallback, useEffect, useRef, useState } from 'react';

const STARTS = 5; // pixels before a press becomes a drag

/**
 * Dragging a part from the shelf or on the page. `slotFor(item, x, y)` finds the place under the pointer (window coordinates), with a `key`
 * that changes when the place does. `onDrop(item, slot)` puts it there, and `onClick(item)` is a press without a drag. `onPull(x, y)` is
 * asked all the time, so that the page can scroll while the pointer rests at its edge: it returns whether it did. Escape stops it.
 *
 * `ghost` is the element that follows the pointer. It is moved without drawing anything else anew, so it never lags behind.
 */
export function usePartDrag({ slotFor, onDrop, onClick, onPull }) {
  const [drag, setDrag] = useState(null), latest = useRef(null), ghost = useRef(null), item = drag?.item;
  useEffect(() => { latest.current = { slotFor, onDrop, onClick, onPull }; });
  const grab = useCallback((event, next) => {
    if (event.button) return;
    event.target.releasePointerCapture?.(event.pointerId);
    if (event.pointerType !== 'touch') event.preventDefault();
    setDrag({ item: next, from: { x: event.clientX, y: event.clientY }, isMoving: false, slot: null });
  }, []);
  const from = drag?.from;
  useEffect(() => {
    if (!item) return undefined;
    let next = 0, at = from, isNew = false, isMoving = false, key = null;
    const look = () => {
      next = requestAnimationFrame(look);
      if (!latest.current.onPull(at.x, at.y) && !isNew) return;
      isNew = false;
      const slot = latest.current.slotFor(item, at.x, at.y);
      if ((slot?.key ?? null) !== key) { key = slot?.key ?? null; setDrag((old) => old && { ...old, slot }); }
    };
    const move = (event) => {
      at = { x: event.clientX, y: event.clientY }; isNew = true;
      if (!isMoving && Math.hypot(at.x - from.x, at.y - from.y) > STARTS) { isMoving = true; setDrag((old) => old && { ...old, isMoving }); next = requestAnimationFrame(look); }
      if (!ghost.current) return;
      ghost.current.style.translate = `${at.x}px ${at.y}px`;
      ghost.current.toggleAttribute('data-left', at.x > window.innerWidth - 300);
    };
    const end = (event) => {
      setDrag(null);
      if (!isMoving) { latest.current.onClick(item); return; }
      const slot = latest.current.slotFor(item, event.clientX, event.clientY);
      if (slot) latest.current.onDrop(item, slot);
    };
    const stop = () => setDrag(null), press = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stop(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', press, true);
    return () => { cancelAnimationFrame(next); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', press, true); };
  }, [item, from]);
  return { drag: drag?.isMoving ? drag : null, grab, ghost };
}
