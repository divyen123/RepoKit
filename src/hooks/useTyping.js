import { useEffect, useRef } from 'react';
import { byId } from '../page/frame.js';

/**
 * Lets people type right on the page. `id` is the part whose words are open, or null. `onDone(words)` hears the new ones, or null when
 * they stay as they were. The page itself is left as it was found, so that only the edit changes it.
 */
export function useTyping(doc, id, onDone) {
  const latest = useRef(null);
  useEffect(() => { latest.current = onDone; });
  useEffect(() => {
    const text = [...(byId(doc, id)?.childNodes || [])].find((node) => node.nodeType === 3 && node.data.trim());
    if (!text) return undefined;
    const field = doc.createElement('span'), before = text.data.trim();
    field.contentEditable = 'plaintext-only';
    field.style.cssText = 'outline:0;user-select:text;cursor:text;min-width:1ch;caret-color:currentColor!important';
    field.textContent = before;
    text.replaceWith(field);
    doc.defaultView.focus(); field.focus(); doc.getSelection().selectAllChildren(field);
    let isOver = false;
    const end = (isKept) => {
      if (isOver) return;
      isOver = true;
      const words = field.textContent.replace(/\s+/g, ' ').trim();
      field.replaceWith(text);
      latest.current(isKept && words && words !== before ? words : null);
    };
    const key = (event) => { event.stopPropagation(); if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); end(event.key === 'Enter'); } };
    const press = (event) => { if (!field.contains(event.target)) end(true); }, still = (event) => event.preventDefault(), leave = () => end(true);
    doc.addEventListener('keydown', key, true); doc.addEventListener('pointerdown', press, true); doc.addEventListener('click', still, true); field.addEventListener('blur', leave);
    return () => { doc.removeEventListener('keydown', key, true); doc.removeEventListener('pointerdown', press, true); doc.removeEventListener('click', still, true); field.removeEventListener('blur', leave); if (!isOver) { isOver = true; field.replaceWith(text); } };
  }, [doc, id]);
}
