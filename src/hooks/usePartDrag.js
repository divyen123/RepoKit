import { useCallback, useEffect, useRef, useState } from 'react';

const STARTS = 4; // pixels before a press becomes a drag

/**
 * Dragging a part from the shelf or on the page. `slotFor(item, x, y)` finds the place under the pointer (window coordinates),
 * `onDrop(item, slot)` puts it there, `onClick(item)` is a press without a drag. Escape stops it.
 */
export function usePartDrag({ slotFor, onDrop, onClick }) {
  const [drag, setDrag] = useState(null), latest = useRef(null), isOn = Boolean(drag);
  useEffect(() => { latest.current = { slotFor, onDrop, onClick, drag }; });
  const grab = useCallback((event, item) => {
    if (event.button) return;
    event.target.releasePointerCapture?.(event.pointerId);
    if (event.pointerType !== 'touch') event.preventDefault();
    setDrag({ item, from: { x: event.clientX, y: event.clientY }, x: event.clientX, y: event.clientY, isMoving: false, slot: null });
  }, []);
  useEffect(() => {
    if (!isOn) return undefined;
    const move = (event) => {
      const { drag: now, slotFor: find } = latest.current, isMoving = now?.isMoving || Math.hypot(event.clientX - now.from.x, event.clientY - now.from.y) > STARTS;
      setDrag({ ...now, x: event.clientX, y: event.clientY, isMoving, slot: isMoving ? find(now.item, event.clientX, event.clientY) : null });
    };
    const end = () => { const { drag: now, onDrop: drop, onClick: click } = latest.current; setDrag(null); if (!now.isMoving) click(now.item); else if (now.slot) drop(now.item, now.slot); };
    const stop = () => setDrag(null), key = (event) => { if (event.key === 'Escape') { event.preventDefault(); stop(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', key); };
  }, [isOn]);
  return { drag: drag?.isMoving ? drag : null, grab };
}
