import { shiftHint } from '../core/page/layoutShifts.js';

const rect = ({ x, y, width, height }) => ({ x, y, width, height });

// Keep timing and geometry only. No image URLs, network reads or DOM nodes enter the history.
export function shiftSources() {
  const signals = [];
  const note = (kind, at = performance.now()) => {
    signals.push({ kind, at });
    if (signals.length > 80) signals.shift();
  };
  document.addEventListener('load', ({ target }) => {
    if (target.localName === 'img' && !target.closest('[data-rk-own]')) note('image');
  }, true);
  document.fonts?.addEventListener('loadingdone', () => note('font'));
  return {
    change(move, at) {
      note(move.type === 'childList' && move.addedNodes.length ? 'content' : 'style', at);
    },
    read({ startTime, value, hadRecentInput, sources = [] }) {
      const parts = [];
      for (const { node, previousRect, currentRect } of sources) {
        const el = node?.nodeType === 1 ? node : node?.parentElement;
        if (!el || el.closest('[data-rk-own]')) continue;
        parts.push({ tag: el.localName, before: rect(previousRect), after: rect(currentRect) });
      }
      return { at: startTime, score: value, isExpected: hadRecentInput, width: window.innerWidth,
        height: window.innerHeight, hint: shiftHint(startTime, signals), parts };
    },
  };
}
